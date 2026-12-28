import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { Digest } from "../domain/digests/digest.js"
import type { EventPayloads } from "../domain/events/payloads.js"
import { Notification } from "../domain/notifications/notification.js"
import { Post } from "../domain/posts/post.js"
import { Source } from "../domain/sources/source.js"
import { MemoryEventBus } from "../infrastructure/events/memoryEventBus.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { replacing, testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { listNotificationsContract } from "./contracts/index.js"
import { notificationRoutes } from "./notifications.js"
import { featuresOff } from "../test/support/featuresOff.js"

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
    return testStorage({
        users: [testUser("u1"), testUser("u2")],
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
                publishedAt: at(0),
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

async function start(t: TestContext) {
    const repositories = await seed()
    const events = new MemoryEventBus<EventPayloads>()
    t.after(() => events.close())
    const unreadChanges: EventPayloads["unread.changed"][] = []
    events.subscribe("unread.changed", (payload) => unreadChanges.push(payload))
    const app = await createRouteTestApp(
        t,
        notificationRoutes({
            deps: {
                ...featuresOff,
                ...repositories,
                events,
                now: () => readTime,
            },
            sessionUserId: async (token) => {
                if (token === "valid") return "u1"
                if (token === "other") return "u2"
            },
        }),
    )
    return { app, unreadChanges }
}

const signedIn = { cookie: "session=valid" }
const otherReader = { cookie: "session=other" }

test("every notification route requires a session", async (t) => {
    const { app } = await start(t)
    for (const [method, url, payload] of [
        ["GET", "/notifications"],
        ["GET", "/notifications/unread-count"],
        ["POST", "/notifications/n-post/read"],
        ["POST", "/notifications/read-all"],
        ["POST", "/notifications/read-by-post", { postId: "p1" }],
    ] as const) {
        const response = await app.inject({ method, url, payload })
        assert.equal(response.statusCode, 401, url)
        assert.equal(response.json().error, "signed-out")
    }
})

test("the feed lists the user's notifications newest first, with what each item shows", async (t) => {
    const { app } = await start(t)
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
        unreadCount: 3,
        unreadSequence: 1,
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

test("the feed paginates with a cursor and rejects out-of-range page sizes", async (t) => {
    const { app } = await start(t)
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
    assert.equal(first.unreadCount, 3)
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
    assert.equal(second.unreadCount, undefined)
    assert.equal(second.unreadSequence, undefined)
    for (const limit of [0, 101]) {
        const invalid = await app.inject({
            method: "GET",
            url: `/notifications?limit=${limit}`,
            headers: signedIn,
        })
        assert.equal(invalid.statusCode, 400)
    }
})

test("marking one read returns the new unread count and announces it once", async (t) => {
    const { app, unreadChanges } = await start(t)
    const count = await app.inject({
        method: "GET",
        url: "/notifications/unread-count",
        headers: signedIn,
    })
    assert.deepEqual(count.json(), {
        ok: true,
        unreadCount: 3,
        unreadSequence: 1,
    })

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
            unreadSequence: 2,
        })
    }
    assert.deepEqual(unreadChanges, [
        {
            userId: "u1",
            kind: "notifications",
            unreadCount: 2,
            unreadSequence: 2,
        },
    ])
})

test("another user's or a missing notification is not found and stays unread", async (t) => {
    const { app } = await start(t)
    for (const id of ["n-other", "missing"]) {
        const response = await app.inject({
            method: "POST",
            url: `/notifications/${id}/read`,
            headers: signedIn,
        })
        assert.equal(response.statusCode, 404)
        assert.equal(response.json().error, "notification-not-found")
    }
    const otherCount = await app.inject({
        method: "GET",
        url: "/notifications/unread-count",
        headers: otherReader,
    })
    assert.deepEqual(otherCount.json(), {
        ok: true,
        unreadCount: 1,
        unreadSequence: 1,
    })
})

test("mark all read clears the user's unread notifications only", async (t) => {
    const { app, unreadChanges } = await start(t)
    const response = await app.inject({
        method: "POST",
        url: "/notifications/read-all",
        headers: signedIn,
    })
    assert.deepEqual(response.json(), {
        ok: true,
        marked: 3,
        unreadCount: 0,
        unreadSequence: 2,
    })
    for (const [headers, unreadCount, unreadSequence] of [
        [signedIn, 0, 2],
        [otherReader, 1, 1],
    ] as const) {
        const count = await app.inject({
            method: "GET",
            url: "/notifications/unread-count",
            headers,
        })
        assert.deepEqual(count.json(), {
            ok: true,
            unreadCount,
            unreadSequence,
        })
    }

    const again = await app.inject({
        method: "POST",
        url: "/notifications/read-all",
        headers: signedIn,
    })
    assert.deepEqual(again.json(), {
        ok: true,
        marked: 0,
        unreadCount: 0,
        unreadSequence: 2,
    })
    assert.deepEqual(unreadChanges, [
        {
            userId: "u1",
            kind: "notifications",
            unreadCount: 0,
            unreadSequence: 2,
        },
    ])
})

test("opening a Post reads its new_post notification, idempotently, and never a burst", async (t) => {
    const { app, unreadChanges } = await start(t)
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
            unreadSequence: 2,
        })
    }
    // "a" is one of the burst's Posts: opening it keeps the burst unread.
    const burstPost = await app.inject({
        method: "POST",
        url: "/notifications/read-by-post",
        headers: signedIn,
        payload: { postId: "a" },
    })
    assert.deepEqual(burstPost.json(), {
        ok: true,
        marked: 0,
        unreadCount: 2,
        unreadSequence: 2,
    })
    const feed = await app.inject({
        method: "GET",
        url: "/notifications",
        headers: signedIn,
    })
    const { notifications } =
        listNotificationsContract.schema.response[200].parse(feed.json())
    assert.deepEqual(
        Object.fromEntries(
            notifications.map(({ notificationId, readAt }) => [
                notificationId,
                readAt,
            ]),
        ),
        { "n-post": readTime.toISOString(), "n-burst": null, "n-digest": null },
    )
    const otherCount = await app.inject({
        method: "GET",
        url: "/notifications/unread-count",
        headers: otherReader,
    })
    assert.deepEqual(otherCount.json(), {
        ok: true,
        unreadCount: 1,
        unreadSequence: 1,
    })
    assert.deepEqual(unreadChanges, [
        {
            userId: "u1",
            kind: "notifications",
            unreadCount: 2,
            unreadSequence: 2,
        },
    ])
})

test("mark all read answers and publishes the unread count left after marking", async (t) => {
    const repositories = await seed()
    const events = new MemoryEventBus<EventPayloads>()
    t.after(() => events.close())
    const unreadChanges: EventPayloads["unread.changed"][] = []
    events.subscribe("unread.changed", (payload) => unreadChanges.push(payload))
    // A Notification created just after the marking committed stays unread.
    const notifications = replacing(repositories.notifications, {
        countUnread: async () => ({ unreadCount: 1, unreadSequence: 5 }),
    })
    const app = await createRouteTestApp(
        t,
        notificationRoutes({
            deps: {
                ...featuresOff,
                ...repositories,
                notifications,
                events,
                now: () => readTime,
            },
            sessionUserId: async () => "u1",
        }),
    )
    const response = await app.inject({
        method: "POST",
        url: "/notifications/read-all",
        headers: signedIn,
    })
    assert.deepEqual(response.json(), {
        ok: true,
        marked: 3,
        unreadCount: 1,
        unreadSequence: 5,
    })
    assert.deepEqual(unreadChanges, [
        {
            userId: "u1",
            kind: "notifications",
            unreadCount: 1,
            unreadSequence: 5,
        },
    ])
})

test("mark all read still succeeds when counting afterwards fails, leaving the count out", async (t) => {
    const repositories = await seed()
    const events = new MemoryEventBus<EventPayloads>()
    t.after(() => events.close())
    const notifications = replacing(repositories.notifications, {
        countUnread: async () => {
            throw new Error("pool timeout")
        },
    })
    const app = await createRouteTestApp(
        t,
        notificationRoutes({
            deps: {
                ...featuresOff,
                ...repositories,
                notifications,
                events,
                now: () => readTime,
            },
            sessionUserId: async () => "u1",
        }),
    )
    const response = await app.inject({
        method: "POST",
        url: "/notifications/read-all",
        headers: signedIn,
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true, marked: 3 })
})

test("mark all read with a failed count still tells the reader's other tabs", async (t) => {
    const repositories = await seed()
    const events = new MemoryEventBus<EventPayloads>()
    t.after(() => events.close())
    const unreadChanges: EventPayloads["unread.changed"][] = []
    events.subscribe("unread.changed", (payload) => unreadChanges.push(payload))
    let counts = 0
    const notifications = replacing(repositories.notifications, {
        // The count right after marking fails; the event's own recount works.
        countUnread: async (userId: string) => {
            counts++
            if (counts === 1) throw new Error("pool timeout")
            return repositories.notifications.countUnread(userId)
        },
    })
    const app = await createRouteTestApp(
        t,
        notificationRoutes({
            deps: {
                ...featuresOff,
                ...repositories,
                notifications,
                events,
                now: () => readTime,
            },
            sessionUserId: async () => "u1",
        }),
    )
    const response = await app.inject({
        method: "POST",
        url: "/notifications/read-all",
        headers: signedIn,
    })
    assert.deepEqual(response.json(), { ok: true, marked: 3 })
    // The answer doesn't wait for the event's recount.
    await t.waitFor(() => assert.equal(unreadChanges.length, 1))
    assert.deepEqual(unreadChanges, [
        {
            userId: "u1",
            kind: "notifications",
            unreadCount: 0,
            unreadSequence: 2,
        },
    ])
})
