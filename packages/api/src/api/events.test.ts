import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import cookie from "@fastify/cookie"
import cors from "@fastify/cors"
import Fastify, { type FastifyInstance } from "fastify"
import type { Redis } from "ioredis"
import { RealtimeHub } from "../application/realtime/realtimeHub.js"
import type { EventBus } from "../domain/events/eventBus.js"
import type { EventPayloads } from "../domain/events/payloads.js"
import { isEventName } from "../infrastructure/events/eventsPlugin.js"
import { MemoryEventBus } from "../infrastructure/events/memoryEventBus.js"
import { RedisEventBus } from "../infrastructure/events/redisEventBus.js"
import {
    closeRedisConnection,
    createRedisConnection,
    waitForRedis,
} from "../infrastructure/redis/redisConnection.js"
import { parseEventPayload } from "../domain/events/payloads.js"
import {
    skipWithoutDocker,
    startRedisContainer,
    type RedisContainer,
} from "../test/support/redisContainer.js"
import { StreamClient } from "../test/support/sseClient.js"
import { eventRoutes, subscriptionChangeHook } from "./events.js"

const feedA = "https://a.example/rss"
const feedB = "https://b.example/rss"

/** Session token → user. */
const sessions = new Map([
    ["token-1", "u1"],
    ["token-2", "u2"],
])

type Instance = {
    app: FastifyInstance
    hub: RealtimeHub
    url: string
    links: Map<string, string[]>
    setUp(value: boolean): void
}

async function startInstance(
    bus: EventBus<EventPayloads>,
    options: { heartbeatMs?: number; linksLoaded?: Promise<void> } = {},
): Promise<Instance> {
    const links = new Map<string, string[]>([
        ["u1", [feedA]],
        ["u2", [feedB]],
    ])
    let up = true
    const hub = new RealtimeHub({
        events: bus,
        subscriptions: {
            async listActiveLinks(userIds) {
                await options.linksLoaded
                return new Map(
                    userIds.map((id) => [id, new Set(links.get(id))]),
                )
            },
        },
        available: async () => up,
        log: { warn() {} },
        heartbeatMs: options.heartbeatMs ?? 60_000,
    })
    const app = Fastify({ logger: false })
    await app.register(cookie)
    await app.register(cors, {
        origin: "http://localhost:5173",
        credentials: true,
    })
    app.addHook(
        "onResponse",
        subscriptionChangeHook((userId) => hub.invalidate(userId)),
    )
    await app.register(
        eventRoutes({
            hub,
            sessionUserId: async (token) =>
                token ? sessions.get(token) : undefined,
        }),
    )
    // Stand-ins for the subscribe and unsubscribe routes of `feed.ts`.
    app.post("/feed", async (request) => {
        const { userId, rawRssLink } = request.body as Record<string, string>
        links.set(userId, [...(links.get(userId) ?? []), rawRssLink])
        return { ok: true }
    })
    const address = await app.listen({ port: 0, host: "127.0.0.1" })
    return {
        app,
        hub,
        url: address,
        links,
        setUp: (value) => (up = value),
    }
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
            await sleep(25)
        }
    }
}

const refreshing = (rssLink: string) =>
    ({ rssLink, status: "refreshing", refresh: {} }) as const

describe("event stream", () => {
    let bus: MemoryEventBus<EventPayloads>
    let instance: Instance
    const clients: StreamClient[] = []

    async function open(init: Parameters<typeof StreamClient.open>[1] = {}) {
        const client = await StreamClient.open(instance.url, init)
        clients.push(client)
        return client
    }

    before(async () => {
        bus = new MemoryEventBus<EventPayloads>()
        instance = await startInstance(bus, { heartbeatMs: 50 })
    })

    after(async () => {
        for (const client of clients) client.close()
        await instance.app.close()
    })

    test("refuses a request without a session", async () => {
        const client = await open()
        assert.equal(client.status, 401)
        const signedOut = await open({ token: "unknown" })
        assert.equal(signedOut.status, 401)
    })

    test("streams with SSE headers that proxies do not buffer", async () => {
        const client = await open({ token: "token-1" })
        assert.equal(client.status, 200)
        assert.match(
            client.headers.get("content-type") ?? "",
            /^text\/event-stream/,
        )
        assert.equal(client.headers.get("x-accel-buffering"), "no")
        assert.match(client.headers.get("cache-control") ?? "", /no-transform/)
        assert.equal(
            client.headers.get("access-control-allow-origin"),
            "http://localhost:5173",
        )
        assert.equal(
            client.headers.get("access-control-allow-credentials"),
            "true",
        )
        await eventually(() =>
            assert.deepEqual(client.frames[0], {
                event: "ready",
                data: { resync: false, heartbeatMs: 50 },
            }),
        )
    })

    test("forwards the user's own events and shared refresh events of their Subscriptions", async () => {
        const mine = await open({ token: "token-1" })
        const theirs = await open({ token: "token-2" })
        await eventually(() =>
            assert.equal(instance.hub.connectionCount >= 2, true),
        )

        await bus.publish("unread.changed", {
            userId: "u1",
            kind: "notifications",
            unreadCount: 4,
        })
        await bus.publish("notification.created", {
            userId: "u2",
            notificationId: "n1",
            type: "new_post",
            createdAt: "2026-11-23T12:00:00.000Z",
        })
        await bus.publish("source.refreshState", refreshing(feedA))
        await bus.publish("source.refreshState", refreshing(feedB))

        await eventually(() => {
            assert.deepEqual(
                mine.events().map((frame) => [frame.event, frame.data]),
                [
                    [
                        "unread.changed",
                        { userId: "u1", kind: "notifications", unreadCount: 4 },
                    ],
                    ["source.refreshState", refreshing(feedA)],
                ],
            )
            assert.deepEqual(
                theirs.events().map((frame) => frame.event),
                ["notification.created", "source.refreshState"],
            )
        })
        const ids = mine.events().map((frame) => frame.id)
        assert.ok(ids.every((id) => typeof id === "string" && id.length > 0))
        assert.equal(new Set(ids).size, ids.length)
    })

    test("a Subscription made on this instance adds its refresh events", async () => {
        const client = await open({ token: "token-1" })
        await eventually(() => assert.ok(client.frames.length > 0))
        const subscribe = await fetch(`${instance.url}/feed`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ userId: "u1", rawRssLink: feedB }),
        })
        assert.equal(subscribe.status, 200)
        await eventually(async () => {
            await bus.publish("source.refreshState", refreshing(feedB))
            assert.ok(client.events("source.refreshState").length > 0)
        })
        instance.links.set("u1", [feedA])
    })

    test("sends heartbeats", async () => {
        const client = await open({ token: "token-1" })
        await eventually(() =>
            assert.ok(client.events("heartbeat").length >= 2),
        )
    })

    test("a resumed stream is told to resync because nothing is replayed", async () => {
        const header = await open({ token: "token-1", lastEventId: "abc-7" })
        const query = await open({
            token: "token-1",
            query: "?lastEventId=abc-7",
        })
        for (const client of [header, query])
            await eventually(() =>
                assert.deepEqual(client.frames[0]?.data, {
                    resync: true,
                    heartbeatMs: 50,
                }),
            )
    })

    test("503 while the broker is down; open streams end so clients poll", async () => {
        const client = await open({ token: "token-1" })
        await eventually(() => assert.ok(client.frames.length > 0))
        instance.setUp(false)
        try {
            await eventually(() => assert.equal(client.ended, true))
            const refused = await open({ token: "token-1" })
            assert.equal(refused.status, 503)
        } finally {
            instance.setUp(true)
        }
        const recovered = await open({ token: "token-1" })
        assert.equal(recovered.status, 200)
    })

    test("a client that goes away is disconnected from the hub", async () => {
        const before = instance.hub.connectionCount
        const client = await open({ token: "token-2" })
        await eventually(() =>
            assert.equal(instance.hub.connectionCount, before + 1),
        )
        client.close()
        await eventually(() =>
            assert.equal(instance.hub.connectionCount, before),
        )
    })
})

test("a stream says ready only once every event reaches it", async (t) => {
    const bus = new MemoryEventBus<EventPayloads>()
    let loaded = () => {}
    const instance = await startInstance(bus, {
        linksLoaded: new Promise((resolve) => (loaded = resolve)),
    })
    const client = await StreamClient.open(instance.url, { token: "token-1" })
    t.after(async () => {
        loaded()
        client.close()
        await instance.app.close()
    })
    await eventually(() => assert.equal(instance.hub.connectionCount, 1))
    // The reader's Subscriptions are still loading: this one would be lost.
    await bus.publish("source.refreshState", refreshing(feedA))
    await sleep(100)
    assert.deepEqual(client.frames, [])

    loaded()
    await eventually(() => assert.equal(client.frames[0]?.event, "ready"))
    await bus.publish("source.refreshState", refreshing(feedA))
    await eventually(() => assert.equal(client.events().length, 1))
})

test("closing the app ends open streams promptly", async () => {
    const bus = new MemoryEventBus<EventPayloads>()
    const instance = await startInstance(bus)
    const client = await StreamClient.open(instance.url, { token: "token-1" })
    await eventually(() => assert.equal(instance.hub.connectionCount, 1))
    const started = Date.now()
    await instance.app.close()
    assert.ok(Date.now() - started < 2_000, "close did not wait on the stream")
    await eventually(() => assert.equal(client.ended, true))
})

describe("event stream across instances", { skip: skipWithoutDocker() }, () => {
    let container: RedisContainer
    const connections: Redis[] = []
    const buses: RedisEventBus<EventPayloads>[] = []
    const instances: Instance[] = []

    async function redisBus() {
        const publisher = createRedisConnection(container.url, "command")
        const subscriber = createRedisConnection(container.url, "subscriber")
        connections.push(publisher, subscriber)
        assert.ok(await waitForRedis(publisher))
        const bus = new RedisEventBus<EventPayloads>({
            publisher,
            subscriber,
            log: { error() {} },
            isEventName,
            parsePayload: parseEventPayload,
        })
        await bus.ready()
        buses.push(bus)
        return bus
    }

    before(async () => {
        container = await startRedisContainer()
    })

    after(async () => {
        for (const instance of instances) await instance.app.close()
        for (const bus of buses) await bus.close()
        await Promise.all(connections.map(closeRedisConnection))
        container?.remove()
    })

    test("an event published on instance A reaches a client connected to instance B", async () => {
        const busA = await redisBus()
        const busB = await redisBus()
        const a = await startInstance(busA)
        const b = await startInstance(busB)
        instances.push(a, b)

        const client = await StreamClient.open(b.url, { token: "token-1" })
        await eventually(() => assert.equal(b.hub.connectionCount, 1))

        await busA.publish("userPost.changed", {
            userId: "u1",
            postId: "p1",
            rssLink: feedA,
            read: true,
            favoriteAt: null,
            laterAt: "2026-11-23T12:00:00.000Z",
        })
        await busA.publish("source.refreshState", {
            rssLink: feedA,
            status: "succeeded",
            refresh: { dueAt: 1_800_000_000_000 },
            lastFetchAt: "2026-11-23T12:00:00.000Z",
        })
        await busA.publish("posts.discovered", {
            userId: "u2",
            rssLink: feedB,
            postIds: ["p2"],
        })

        await eventually(() =>
            assert.deepEqual(
                client.events().map((frame) => frame.event),
                ["userPost.changed", "source.refreshState"],
            ),
        )
        client.close()
    })
})
