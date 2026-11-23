import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { Redis } from "ioredis"
import type { EventBus, EventEnvelope } from "../../domain/events/eventBus.js"
import {
    skipWithoutDocker,
    startRedisContainer,
    type RedisContainer,
} from "../../test/support/redisContainer.js"
import {
    closeRedisConnection,
    createRedisConnection,
} from "../redis/redisConnection.js"
import { MemoryEventBus } from "./memoryEventBus.js"
import { RedisEventBus } from "./redisEventBus.js"

type TestEvents = {
    "unread.changed": { userId: string; count: number }
    "posts.discovered": { rssLink: string }
}

async function eventually(
    check: () => void | Promise<void>,
    timeoutMs = 5_000,
) {
    const deadline = Date.now() + timeoutMs
    for (;;) {
        try {
            await check()
            return
        } catch (error) {
            if (Date.now() > deadline) throw error
            await sleep(50)
        }
    }
}

test("subscribers receive only the events they subscribed to", async () => {
    const bus = new MemoryEventBus<TestEvents>()
    const unread: TestEvents["unread.changed"][] = []
    const all: EventEnvelope<TestEvents>[] = []
    bus.subscribe("unread.changed", (payload) => unread.push(payload))
    bus.subscribeAll((event) => all.push(event))

    await bus.publish("unread.changed", { userId: "u1", count: 3 })
    await bus.publish("posts.discovered", { rssLink: "https://a.example/rss" })

    assert.deepEqual(unread, [{ userId: "u1", count: 3 }])
    assert.deepEqual(
        all.map((event) => event.name),
        ["unread.changed", "posts.discovered"],
    )
})

test("a failing subscriber does not stop the others", async () => {
    const errors: string[] = []
    const bus = new MemoryEventBus<TestEvents>((_error, name) =>
        errors.push(name),
    )
    const received: number[] = []
    bus.subscribe("unread.changed", () => {
        throw new Error("boom")
    })
    bus.subscribe("unread.changed", (payload) => received.push(payload.count))

    await bus.publish("unread.changed", { userId: "u1", count: 1 })

    assert.deepEqual(received, [1])
    assert.deepEqual(errors, ["unread.changed"])
})

test("unsubscribing and closing end delivery; close tells each subscriber", async () => {
    const bus = new MemoryEventBus<TestEvents>()
    const received: number[] = []
    let closed = 0
    const unsubscribe = bus.subscribe("unread.changed", (payload) =>
        received.push(payload.count),
    )
    bus.subscribeAll(() => {}, { onClose: () => (closed += 1) })

    await bus.publish("unread.changed", { userId: "u1", count: 1 })
    unsubscribe()
    await bus.publish("unread.changed", { userId: "u1", count: 2 })
    await bus.close()

    assert.deepEqual(received, [1])
    assert.equal(closed, 1)
    await assert.rejects(
        bus.publish("unread.changed", { userId: "u1", count: 3 }),
    )
})

describe("Redis event bus", { skip: skipWithoutDocker() }, () => {
    let redis: RedisContainer
    const connections: Redis[] = []
    const buses: RedisEventBus<TestEvents>[] = []
    const log = { error: () => {} }

    function instance(): RedisEventBus<TestEvents> {
        const publisher = createRedisConnection(redis.url, "command")
        const subscriber = createRedisConnection(redis.url, "subscriber")
        connections.push(publisher, subscriber)
        const bus = new RedisEventBus<TestEvents>({
            publisher,
            subscriber,
            log,
        })
        buses.push(bus)
        return bus
    }

    before(async () => {
        redis = await startRedisContainer()
    })

    after(async () => {
        await Promise.all(buses.map((bus) => bus.close()))
        await Promise.all(connections.map(closeRedisConnection))
        redis?.remove()
    })

    test("every instance receives every event, including its own", async () => {
        const first = instance()
        const second = instance()
        await Promise.all([first.ready(), second.ready()])
        const seen: Record<string, EventEnvelope<TestEvents>[]> = {
            first: [],
            second: [],
        }
        first.subscribeAll((event) => seen.first!.push(event))
        second.subscribeAll((event) => seen.second!.push(event))

        await first.publish("unread.changed", { userId: "u1", count: 4 })

        const expected = [
            { name: "unread.changed", payload: { userId: "u1", count: 4 } },
        ]
        await eventually(() => {
            assert.deepEqual(seen.first, expected)
            assert.deepEqual(seen.second, expected)
        })
    })

    test("publishing fails fast while Redis is down and delivery resumes after it returns", async () => {
        const publisher = instance()
        const listener = instance()
        await Promise.all([publisher.ready(), listener.ready()])
        const counts: number[] = []
        listener.subscribe("unread.changed", (payload) =>
            counts.push(payload.count),
        )

        await redis.stop()
        await assert.rejects(
            publisher.publish("unread.changed", { userId: "u1", count: 1 }),
        )
        await redis.start()

        await eventually(async () => {
            await publisher.publish("unread.changed", {
                userId: "u1",
                count: 2,
            })
            assert.ok(counts.includes(2))
        }, 15_000)
    })
})

describe("RedisEventBus payload validation", () => {
    test("drops and logs messages whose payload fails validation", async () => {
        const { EventEmitter } = await import("node:events")
        const { parseEventPayload } =
            await import("../../domain/events/payloads.js")
        const subscriber = Object.assign(new EventEmitter(), {
            status: "ready",
            subscribe: async () => 1,
            unsubscribe: async () => 1,
        })
        const logged: string[] = []
        const bus = new RedisEventBus<
            import("../../domain/events/payloads.js").EventPayloads
        >({
            publisher: {} as Redis,
            subscriber: subscriber as unknown as Redis,
            log: { error: (_details, message) => logged.push(message) },
            parsePayload: parseEventPayload,
        })
        const seen: unknown[] = []
        bus.subscribe("posts.discovered", (payload) => seen.push(payload))
        const send = (payload: unknown) =>
            subscriber.emit(
                "message",
                "media-crawler:events",
                JSON.stringify({ name: "posts.discovered", payload }),
            )

        send({ userId: "u1", rssLink: "r", postIds: [] })
        send({ userId: "u1", rssLink: "r", postIds: ["p1"] })

        assert.deepEqual(seen, [
            { userId: "u1", rssLink: "r", postIds: ["p1"] },
        ])
        assert.deepEqual(logged, ["invalid event payload dropped"])
        await bus.close()
    })
})
