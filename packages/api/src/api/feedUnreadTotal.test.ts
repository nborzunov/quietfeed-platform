import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { resolveSourceLink } from "../application/sources/resolveSourceLink.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { UserPost } from "../domain/userPosts/userPost.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { memoryRepositories } from "../test/support/memoryRepositories.js"
import { feedRoutes, type FeedDeps } from "./feed.js"

const active = "https://example.com/active.xml"
const removed = "https://example.com/removed.xml"

function start(t: TestContext) {
    const repositories = memoryRepositories({
        subscriptions: [
            new Subscription({ userId: "u1", rssLink: active }),
            new Subscription({
                userId: "u1",
                rssLink: removed,
                removedAt: new Date("2026-11-01T00:00:00Z"),
            }),
        ],
        userPosts: [
            ...["a", "b", "c"].map(
                (id) =>
                    new UserPost({
                        userId: "u1",
                        postId: id,
                        rssLink: active,
                        readState: id === "c" ? "read" : "unread",
                    }),
            ),
            new UserPost({
                userId: "u1",
                postId: "gone",
                rssLink: removed,
                readState: "unread",
            }),
            new UserPost({
                userId: "u2",
                postId: "other",
                rssLink: active,
                readState: "unread",
            }),
        ],
    })
    const deps: FeedDeps = {
        ...repositories,
        sourceLinks: { resolve: resolveSourceLink },
        feeds: {
            async fetch() {
                throw new Error("Unread counts should come from stored Posts")
            },
        },
    }
    return createRouteTestApp(
        t,
        feedRoutes(deps, async (token) =>
            token === "valid" ? "u1" : undefined,
        ),
    )
}

test("the unread total counts unread Posts in active Subscriptions only", async (t) => {
    const app = await start(t)
    const response = await app.inject({
        method: "GET",
        url: "/feed/unread-total?userId=u1",
        headers: { cookie: "session=valid" },
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true, unreadTotal: 2 })
    assert.equal(response.headers["cache-control"], "no-store")
})

test("the unread total needs a session for the same user", async (t) => {
    const app = await start(t)
    const anonymous = await app.inject({
        method: "GET",
        url: "/feed/unread-total?userId=u1",
    })
    assert.equal(anonymous.statusCode, 401)
    const other = await app.inject({
        method: "GET",
        url: "/feed/unread-total?userId=u2",
        headers: { cookie: "session=valid" },
    })
    assert.equal(other.statusCode, 403)
})
