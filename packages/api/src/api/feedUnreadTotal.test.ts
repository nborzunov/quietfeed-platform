import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { resolveSourceLink } from "../application/sources/resolveSourceLink.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { Post } from "../domain/posts/post.js"
import { Source } from "../domain/sources/source.js"
import { UserPost } from "../domain/userPosts/userPost.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"
import { featuresOff } from "../test/support/featuresOff.js"

const active = "https://example.com/active.xml"
const removed = "https://example.com/removed.xml"

function post(id: string, rssLink: string) {
    return new Post({
        id,
        rssLink,
        title: id,
        link: `https://example.com/${id}`,
        content: "",
        contentSnippet: "",
        summary: "",
    })
}

async function start(t: TestContext) {
    const repositories = await testStorage({
        users: [testUser("u1"), testUser("u2")],
        sources: [active, removed].map(
            (rssLink) => new Source({ rssLink, lastFetchAt: new Date(0) }),
        ),
        posts: [
            ...["a", "b", "c", "other"].map((id) => post(id, active)),
            post("gone", removed),
        ],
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
        ...featuresOff,
        ...repositories,
        now: () => new Date(),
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

test("the unread among some Posts are the reader's own, in the order asked", async (t) => {
    const app = await start(t)
    const ask = (userId: string, postIds: string[]) =>
        app.inject({
            method: "POST",
            url: "/feed/posts/unread-among",
            headers: { cookie: "session=valid" },
            payload: { userId, postIds },
        })
    // "other" is unread for someone else, "c" was read, "missing" is no Post.
    const response = await ask("u1", [
        "b",
        "gone",
        "other",
        "c",
        "missing",
        "a",
    ])
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true, unread: ["b", "gone", "a"] })
    assert.equal((await ask("u2", ["other"])).statusCode, 403)
    const many = (count: number) =>
        Array.from({ length: count }, (_, index) => `p${index}`)
    assert.equal((await ask("u1", many(500))).statusCode, 200)
    assert.equal((await ask("u1", many(501))).statusCode, 400)
})
