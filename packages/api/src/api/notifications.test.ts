import assert from "node:assert/strict"
import { test } from "node:test"
import cookie from "@fastify/cookie"
import {
    serializerCompiler,
    validatorCompiler,
    type ZodTypeProvider,
} from "@fastify/type-provider-zod"
import Fastify from "fastify"
import { Digest } from "../domain/digests/digest.js"
import type { EventPayloads } from "../domain/events/payloads.js"
import { Notification } from "../domain/notifications/notification.js"
import { Post } from "../domain/posts/post.js"
import { Source } from "../domain/sources/source.js"
import { MemoryEventBus } from "../infrastructure/events/memoryEventBus.js"
import { memoryRepositories } from "../test/support/memoryRepositories.js"
import { listNotificationsContract } from "./contracts/index.js"
import { notificationRoutes } from "./notifications.js"

const rssLink = "https://example.com/feed.xml"
const at = (minute: number) => new Date(Date.UTC(2026, 10, 23, 12, minute, 0))
const readTime = new Date("2026-11-23T13:00:00.000Z")

function seed() {
    const notification = (
        id: string,
        minute: number,
        target: Notification["target"],
        userId = "u1",
    ) => new Notification({ id, userId, target, createdAt: at(minute) })
    return memoryRepositories({
        sources: [
            new Source({
                rssLink,
                title: "Example Feed",
                kind: "video",
                imageUrl: "https://example.com/source.png",
                lastFetchAt: at(0),
            }),
        ],
        posts: [
            new Post({
                id: "p1",
                rssLink,
                title: "First Post",
                link: "https://example.com/p1",
                pubDate: at(0).toISOString(),
                content: "",
                contentSnippet: "",
                summary: "",
                imageUrl: "https://example.com/p1.png",
            }),
        ],
        digests: [
            new Digest({
                id: "d1",
                userId: "u1",
                frequency: "daily",
                periodStart: new Date("2026-11-22T00:00:00.000Z"),
                periodEnd: new Date("2026-11-23T00:00:00.000Z"),
                createdAt: at(0),
                posts: [{ postId: "p1", rssLink }],
            }),
        ],
        notifications: [
            notification("n-post", 3, {
                type: "new_post",
                postId: "p1",
                rssLink,
            }),
            notification("n-burst", 2, {
                type: "new_posts_burst",
                rssLink,
                postIds: ["a", "b", "c", "d", "e"],
            }),
            notification("n-digest", 1, {
                type: "digest",
                digestId: "d1",
                postCount: 1,
                titles: ["First Post"],
            }),
            notification(
                "n-other",
                4,
                { type: "new_post", postId: "p1", rssLink },
                "u2",
            ),
        ],
    })
}

async function start() {
    const repositories = seed()
    const events = new MemoryEventBus<EventPayloads>()
    const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    await app.register(cookie)
    await app.register(
        notificationRoutes({
            deps: { ...repositories, events, now: () => readTime },
            sessionUserId: async (token) =>
                token === "valid" ? "u1" : undefined,
        }),
    )
    await app.ready()
    return { app, repositories, events }
}

const signedIn = { cookie: "session=valid" }

test("every notification route requires a session", async () => {
    const { app } = await start()
    for (const [method, url] of [
        ["GET", "/notifications"],
        ["GET", "/notifications/unread-count"],
        ["POST", "/notifications/n-post/read"],
        ["POST", "/notifications/read-all"],
    ] as const) {
        const response = await app.inject({ method, url })
        assert.equal(response.statusCode, 401, url)
        assert.equal(response.json().error, "signed-out")
    }
})

test("the feed lists the user's notifications newest first, with what each item shows", async () => {
    const { app } = await start()
    const response = await app.inject({
        method: "GET",
        url: "/notifications",
        headers: signedIn,
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.headers["cache-control"], "no-store")
    const body = listNotificationsContract.schema.response[200].parse(
        response.json(),
    )
    assert.deepEqual(body, {
        ok: true,
        nextCursor: null,
        notifications: [
            {
                notificationId: "n-post",
                type: "new_post",
                createdAt: at(3).toISOString(),
                readAt: null,
                post: {
                    postId: "p1",
                    title: "First Post",
                    link: "https://example.com/p1",
                    imageUrl: "https://example.com/p1.png",
                },
                source: {
                    rssLink,
                    feedTitle: "Example Feed",
                    kind: "video",
                    imageUrl: "https://example.com/source.png",
                },
            },
            {
                notificationId: "n-burst",
                type: "new_posts_burst",
                createdAt: at(2).toISOString(),
                readAt: null,
                postCount: 5,
                source: {
                    rssLink,
                    feedTitle: "Example Feed",
                    kind: "video",
                    imageUrl: "https://example.com/source.png",
                },
            },
            {
                notificationId: "n-digest",
                type: "digest",
                createdAt: at(1).toISOString(),
                readAt: null,
                digest: {
                    digestId: "d1",
                    frequency: "daily",
                    periodStart: "2026-11-22T00:00:00.000Z",
                    periodEnd: "2026-11-23T00:00:00.000Z",
                    postCount: 1,
                    titles: ["First Post"],
                },
            },
        ],
    })
})

test("the feed is paginated with a cursor", async () => {
    const { app } = await start()
    const first = (
        await app.inject({
            method: "GET",
            url: "/notifications?limit=2",
            headers: signedIn,
        })
    ).json()
    assert.deepEqual(
        first.notifications.map(
            (n: { notificationId: string }) => n.notificationId,
        ),
        ["n-post", "n-burst"],
    )
    assert.ok(first.nextCursor)
    const second = (
        await app.inject({
            method: "GET",
            url: `/notifications?limit=2&cursor=${encodeURIComponent(first.nextCursor)}`,
            headers: signedIn,
        })
    ).json()
    assert.deepEqual(
        second.notifications.map(
            (n: { notificationId: string }) => n.notificationId,
        ),
        ["n-digest"],
    )
    assert.equal(second.nextCursor, null)
})

test("marking one read returns the new unread count and announces it once", async () => {
    const { app, events } = await start()
    const count = await app.inject({
        method: "GET",
        url: "/notifications/unread-count",
        headers: signedIn,
    })
    assert.deepEqual(count.json(), { ok: true, unreadCount: 3 })

    for (let repeat = 0; repeat < 2; repeat++) {
        const response = await app.inject({
            method: "POST",
            url: "/notifications/n-burst/read",
            headers: signedIn,
        })
        assert.equal(response.statusCode, 200)
        assert.deepEqual(response.json(), {
            ok: true,
            notificationId: "n-burst",
            readAt: readTime.toISOString(),
            unreadCount: 2,
        })
    }
    assert.deepEqual(
        events.published.map((event) => event.payload),
        [{ userId: "u1", kind: "notifications", unreadCount: 2 }],
    )
})

test("another user's or a missing notification is not found and stays unread", async () => {
    const { app, repositories } = await start()
    for (const id of ["n-other", "missing"]) {
        const response = await app.inject({
            method: "POST",
            url: `/notifications/${id}/read`,
            headers: signedIn,
        })
        assert.equal(response.statusCode, 404)
        assert.equal(response.json().error, "notification-not-found")
    }
    assert.equal(
        (await repositories.notifications.findById("u2", "n-other"))?.read,
        false,
    )
})

test("mark all read clears the user's unread notifications only", async () => {
    const { app, repositories, events } = await start()
    const response = await app.inject({
        method: "POST",
        url: "/notifications/read-all",
        headers: signedIn,
    })
    assert.deepEqual(response.json(), { ok: true, marked: 3, unreadCount: 0 })
    assert.equal(await repositories.notifications.countUnread("u1"), 0)
    assert.equal(await repositories.notifications.countUnread("u2"), 1)
    assert.deepEqual(
        events.published.map((event) => event.payload),
        [{ userId: "u1", kind: "notifications", unreadCount: 0 }],
    )

    const again = await app.inject({
        method: "POST",
        url: "/notifications/read-all",
        headers: signedIn,
    })
    assert.deepEqual(again.json(), { ok: true, marked: 0, unreadCount: 0 })
    assert.equal(events.published.length, 1)
})

test("opening a Post reads its new_post notification, idempotently, and never a burst", async () => {
    const { app, repositories, events } = await start()
    for (let repeat = 0; repeat < 2; repeat++) {
        const response = await app.inject({
            method: "POST",
            url: "/notifications/read-by-post",
            headers: signedIn,
            payload: { postId: "p1" },
        })
        assert.equal(response.statusCode, 200)
        assert.deepEqual(response.json(), {
            ok: true,
            marked: repeat === 0 ? 1 : 0,
            unreadCount: 2,
        })
    }
    assert.equal(
        (await repositories.notifications.findById("u1", "n-post"))?.read,
        true,
    )
    assert.equal(
        (await repositories.notifications.findById("u2", "n-other"))?.read,
        false,
        "another user's notification for the same Post stays unread",
    )
    assert.deepEqual(
        events.published.map((event) => event.payload),
        [{ userId: "u1", kind: "notifications", unreadCount: 2 }],
    )

    // "a" is one of the burst's Posts: opening it keeps the burst unread.
    const burstPost = await app.inject({
        method: "POST",
        url: "/notifications/read-by-post",
        headers: signedIn,
        payload: { postId: "a" },
    })
    assert.deepEqual(burstPost.json(), { ok: true, marked: 0, unreadCount: 2 })
    assert.equal(
        (await repositories.notifications.findById("u1", "n-burst"))?.read,
        false,
    )

    const signedOut = await app.inject({
        method: "POST",
        url: "/notifications/read-by-post",
        payload: { postId: "p1" },
    })
    assert.equal(signedOut.statusCode, 401)
})

test("opening a Post asks only for the notification types it can read, and counts once", async () => {
    const { app, repositories } = await start()
    const asked: unknown[] = []
    let counts = 0
    const listUnreadByPost = repositories.notifications.listUnreadByPost
    const countUnread = repositories.notifications.countUnread
    repositories.notifications.listUnreadByPost = async (...args) => {
        asked.push(args[2])
        return listUnreadByPost(...args)
    }
    repositories.notifications.countUnread = async (userId) => {
        counts++
        return countUnread(userId)
    }
    const response = await app.inject({
        method: "POST",
        url: "/notifications/read-by-post",
        headers: signedIn,
        payload: { postId: "p1" },
    })
    assert.deepEqual(response.json(), { ok: true, marked: 1, unreadCount: 2 })
    assert.deepEqual(asked, [["new_post"]])
    assert.equal(counts, 1)
})
