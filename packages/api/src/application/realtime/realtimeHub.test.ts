import assert from "node:assert/strict"
import { test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import {
    RealtimeHub,
    RealtimeUnavailable,
    type RealtimeCloseReason,
    type RealtimeEvent,
    type RealtimeHubOptions,
} from "./realtimeHub.js"

const feedA = "https://a.example/rss"
const feedB = "https://b.example/rss"

class RecordingSink {
    events: RealtimeEvent[] = []
    heartbeats = 0
    closed: RealtimeCloseReason[] = []
    send(event: RealtimeEvent) {
        this.events.push(event)
    }
    heartbeat() {
        this.heartbeats += 1
    }
    close(reason: RealtimeCloseReason) {
        this.closed.push(reason)
    }
    names() {
        return this.events.map((event) => event.name)
    }
}

function setup(options: Partial<RealtimeHubOptions> = {}) {
    const bus = new MemoryEventBus<EventPayloads>()
    const links = new Map<string, string[]>([
        ["u1", [feedA]],
        ["u2", [feedB]],
    ])
    let queries = 0
    let up = true
    const clock = { now: 1_000 }
    const hub = new RealtimeHub({
        events: bus,
        subscriptions: {
            async listActiveLinks(userIds) {
                queries += 1
                return new Map(
                    userIds.map((id) => [id, new Set(links.get(id))]),
                )
            },
        },
        available: async () => up,
        log: { warn() {} },
        heartbeatMs: 20,
        audienceMaxAgeMs: 60_000,
        now: () => clock.now,
        ...options,
    })
    return {
        bus,
        hub,
        links,
        clock,
        queries: () => queries,
        setUp: (value: boolean) => (up = value),
    }
}

const refreshing = (rssLink: string) =>
    ({
        rssLink,
        status: "refreshing",
        refresh: {},
    }) as const

async function eventually(
    check: () => void | Promise<void>,
    timeoutMs = 2_000,
) {
    const deadline = Date.now() + timeoutMs
    for (;;) {
        try {
            await check()
            return
        } catch (error) {
            if (Date.now() > deadline) throw error
            await sleep(10)
        }
    }
}

test("user events reach only that user's streams; Source events reach its subscribers", async () => {
    const { bus, hub } = setup()
    const first = new RecordingSink()
    const second = new RecordingSink()
    const other = new RecordingSink()
    await hub.connect("u1", first)
    await hub.connect("u1", second)
    await hub.connect("u2", other)

    await bus.publish("unread.changed", {
        userId: "u1",
        kind: "notifications",
        unreadCount: 2,
    })
    await bus.publish("source.refreshState", refreshing(feedA))
    await bus.publish("source.refreshState", refreshing(feedB))
    await bus.publish(
        "source.refreshState",
        refreshing("https://c.example/rss"),
    )

    assert.deepEqual(first.names(), ["unread.changed", "source.refreshState"])
    assert.deepEqual(second.events, first.events)
    assert.deepEqual(other.names(), ["source.refreshState"])
    assert.deepEqual(
        other.events.map(
            (event) => "rssLink" in event.payload && event.payload.rssLink,
        ),
        [feedB],
    )
    hub.close()
})

test("routing never queries Subscriptions; the list is shared and loaded once per user", async () => {
    const { bus, hub, queries } = setup()
    await hub.connect("u1", new RecordingSink())
    await hub.connect("u1", new RecordingSink())
    for (let i = 0; i < 50; i += 1)
        await bus.publish("source.refreshState", refreshing(feedA))
    assert.equal(queries(), 1)
    hub.close()
})

test("invalidate reloads the list so a new Subscription's Source events arrive", async () => {
    const { bus, hub, links } = setup()
    const sink = new RecordingSink()
    await hub.connect("u1", sink)
    links.set("u1", [feedA, feedB])
    hub.invalidate("u1")
    await eventually(async () => {
        await bus.publish("source.refreshState", refreshing(feedB))
        assert.ok(sink.events.length > 0)
    })
    hub.close()
})

test("an import's progress reloads the list, for the Sources it subscribed to", async () => {
    const { bus, hub, links } = setup()
    const sink = new RecordingSink()
    await hub.connect("u1", sink)
    links.set("u1", [feedA, feedB])
    await bus.publish("import.progress", {
        userId: "u1",
        runId: "r1",
        state: "running",
        total: 2,
        done: 1,
        subscribed: 1,
        alreadySubscribed: 0,
        failed: 0,
    })
    await eventually(async () => {
        await bus.publish("source.refreshState", refreshing(feedB))
        assert.ok(sink.names().includes("source.refreshState"))
    })
    hub.close()
})

test("a user event naming an unknown Source reloads the list, at most once per gap", async () => {
    const { bus, hub, links, queries, clock } = setup({
        audienceHintGapMs: 5_000,
    })
    const sink = new RecordingSink()
    await hub.connect("u1", sink)
    links.set("u1", [feedA, feedB])
    const discovered = {
        userId: "u1",
        rssLink: feedB,
        postIds: ["p1"],
    }
    await bus.publish("posts.discovered", discovered)
    await bus.publish("posts.discovered", discovered)
    await eventually(() => assert.equal(queries(), 2))
    await bus.publish("source.refreshState", refreshing(feedB))
    assert.deepEqual(sink.names(), [
        "posts.discovered",
        "posts.discovered",
        "source.refreshState",
    ])

    links.set("u1", [feedA, feedB, "https://c.example/rss"])
    clock.now += 1_000
    await bus.publish("posts.discovered", {
        ...discovered,
        rssLink: "https://c.example/rss",
    })
    await sleep(20)
    assert.equal(queries(), 2, "inside the gap")
    clock.now += 5_000
    await bus.publish("posts.discovered", {
        ...discovered,
        rssLink: "https://c.example/rss",
    })
    await eventually(() => assert.equal(queries(), 3))
    hub.close()
})

test("lists older than the max age reload on the heartbeat", async () => {
    const { hub, queries, clock } = setup({ audienceMaxAgeMs: 30_000 })
    const sink = new RecordingSink()
    await hub.connect("u1", sink)
    await eventually(() => assert.ok(sink.heartbeats >= 1))
    assert.equal(queries(), 1)
    clock.now += 30_000
    await eventually(() => assert.equal(queries(), 2))
    hub.close()
})

test("streams get heartbeats and end when the broker goes down", async () => {
    const { hub, setUp } = setup()
    const sink = new RecordingSink()
    await hub.connect("u1", sink)
    await eventually(() => assert.ok(sink.heartbeats >= 2))
    setUp(false)
    await eventually(() => assert.deepEqual(sink.closed, ["unavailable"]))
    assert.equal(hub.connectionCount, 0)
    assert.equal(await hub.available(), false)
    hub.close()
})

test("disconnecting stops delivery and forgets the user", async () => {
    const { bus, hub } = setup()
    const sink = new RecordingSink()
    const disconnect = await hub.connect("u1", sink)
    disconnect()
    disconnect()
    assert.equal(hub.connectionCount, 0)
    await bus.publish("source.refreshState", refreshing(feedA))
    assert.deepEqual(sink.events, [])
    hub.close()
})

test("closing the bus ends every stream; a closed hub refuses new ones", async () => {
    const { bus, hub } = setup()
    const sink = new RecordingSink()
    await hub.connect("u1", sink)
    await bus.close()
    assert.deepEqual(sink.closed, ["shutdown"])
    assert.equal(await hub.available(), false)
    await assert.rejects(
        hub.connect("u1", new RecordingSink()),
        RealtimeUnavailable,
    )
})

test("a failed Subscription load disconnects the stream and rejects", async () => {
    const { hub } = setup({
        subscriptions: {
            async listActiveLinks() {
                throw new Error("database down")
            },
        },
    })
    await assert.rejects(
        hub.connect("u1", new RecordingSink()),
        /database down/,
    )
    assert.equal(hub.connectionCount, 0)
    hub.close()
})

test("heartbeat reloads stale users in bounded batches", async (t) => {
    const batches: string[][] = []
    const { hub, clock } = setup({
        audienceMaxAgeMs: 30_000,
        subscriptions: {
            async listActiveLinks(userIds) {
                batches.push(userIds)
                return new Map()
            },
        },
    })
    t.after(() => hub.close())
    const ids = Array.from({ length: 120 }, (_, index) => `reader-${index}`)
    await Promise.all(ids.map((id) => hub.connect(id, new RecordingSink())))
    batches.length = 0
    clock.now += 30_000
    await eventually(() => assert.deepEqual(batches.flat(), ids))
    assert.deepEqual(
        batches.map((batch) => batch.length),
        [100, 20],
    )
})

test("invalidated in-flight results are discarded and disconnected users are not reloaded", async (t) => {
    const firstBatch = Promise.withResolvers<Map<string, Set<string>>>()
    const secondBatch = Promise.withResolvers<Map<string, Set<string>>>()
    const batches: string[][] = []
    const { hub, bus, clock } = setup({
        audienceMaxAgeMs: 30_000,
        subscriptions: {
            async listActiveLinks(userIds) {
                batches.push(userIds)
                if (batches.length === 2) return firstBatch.promise
                if (batches.length === 3) return secondBatch.promise
                return new Map()
            },
        },
    })
    t.after(() => hub.close())
    const sink = new RecordingSink()
    const disconnected = new RecordingSink()
    const [, disconnect] = await Promise.all([
        hub.connect("u1", sink),
        hub.connect("u2", disconnected),
    ])
    clock.now += 30_000
    await eventually(() => assert.equal(batches.length, 2))
    hub.invalidate("u1")
    hub.invalidate("u2")
    disconnect()
    firstBatch.resolve(
        new Map([
            ["u1", new Set([feedA])],
            ["u2", new Set([feedA])],
        ]),
    )
    await eventually(() => assert.deepEqual(batches[2], ["u1"]))
    await bus.publish("source.refreshState", refreshing(feedA))
    assert.deepEqual(sink.events, [])
    assert.deepEqual(disconnected.events, [])
    secondBatch.resolve(new Map([["u1", new Set([feedB])]]))
    await eventually(async () => {
        await bus.publish("source.refreshState", refreshing(feedB))
        assert.equal(sink.events.length, 1)
    })
    assert.equal(batches.length, 3)
})
