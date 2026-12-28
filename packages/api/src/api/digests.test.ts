import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { Digest } from "../domain/digests/digest.js"
import { Post } from "../domain/posts/post.js"
import { Source } from "../domain/sources/source.js"
import { UserPost } from "../domain/userPosts/userPost.js"
import { User } from "../domain/users/user.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { digestRoutes } from "./digests.js"
import { featuresOff } from "../test/support/featuresOff.js"

const now = new Date("2026-11-23T12:00:00.000Z")
const reader = new User({ id: "u1", email: "u1@example.com", createdAt: now })
const FEED = "https://example.com/feed.xml"
const SHOW = "https://example.com/show.xml"

function post(id: string, rssLink: string): Post {
    return new Post({
        id,
        rssLink,
        title: `Title ${id}`,
        link: `https://example.com/${id}`,
        publishedAt: new Date("2026-11-22T10:00:00.000Z"),
        content: `<p>${id}</p>`,
        contentSnippet: `Snippet ${id}`,
        summary: "",
        imageUrl: id === "a" ? "https://images.example/a.jpg" : undefined,
    })
}

function digest(
    id: string,
    day: string,
    posts: { postId: string; rssLink: string }[],
    userId = "u1",
): Digest {
    const end = new Date(`${day}T12:00:00.000Z`)
    return new Digest({
        id,
        userId,
        frequency: "daily",
        periodStart: new Date(end.getTime() - 24 * 60 * 60 * 1000),
        periodEnd: end,
        createdAt: new Date(end.getTime() + 2 * 60 * 1000),
        posts,
    })
}

async function start(t: TestContext) {
    const repositories = await testStorage({
        users: [reader, testUser("u2")],
        sources: [
            new Source({ rssLink: FEED, title: "Feed", lastFetchAt: now }),
            new Source({
                rssLink: SHOW,
                title: "Show",
                kind: "podcast",
                imageUrl: "https://images.example/show.jpg",
                lastFetchAt: now,
            }),
        ],
        posts: [post("a", FEED), post("b", SHOW), post("c", FEED)],
        userPosts: [
            new UserPost({
                userId: "u1",
                postId: "a",
                rssLink: FEED,
                readState: "read",
                favoriteAt: new Date("2026-11-23T09:00:00.000Z"),
            }),
            new UserPost({
                userId: "u1",
                postId: "b",
                rssLink: SHOW,
                readState: "unread",
                laterAt: new Date("2026-11-23T10:00:00.000Z"),
            }),
            new UserPost({
                userId: "u1",
                postId: "c",
                rssLink: FEED,
                readState: "unread",
            }),
        ],
        digests: [
            digest("d-old", "2026-11-21", [{ postId: "a", rssLink: FEED }]),
            digest("d-new", "2026-11-23", [
                { postId: "a", rssLink: FEED },
                { postId: "b", rssLink: SHOW },
                { postId: "c", rssLink: FEED },
            ]),
            digest("d-mid", "2026-11-22", [{ postId: "b", rssLink: SHOW }]),
            digest(
                "d-other",
                "2026-11-23",
                [{ postId: "a", rssLink: FEED }],
                "u2",
            ),
        ],
    })
    return createRouteTestApp(
        t,
        digestRoutes({
            deps: { ...featuresOff, ...repositories },
            sessionUserId: async (token) =>
                token === "valid" ? reader.id : undefined,
        }),
    )
}

const signedIn = { cookie: "session=valid" }

test("Digest routes require a session", async (t) => {
    const app = await start(t)
    for (const url of ["/digests", "/digests/d-new"]) {
        const response = await app.inject({ method: "GET", url })
        assert.equal(response.statusCode, 401, url)
        assert.equal(response.json().error, "signed-out")
    }
})

test("history lists the user's Digests newest first with counts, paginated", async (t) => {
    const app = await start(t)
    const first = await app.inject({
        method: "GET",
        url: "/digests?limit=2",
        headers: signedIn,
    })
    assert.equal(first.statusCode, 200)
    assert.equal(first.headers["cache-control"], "no-store")
    const body = first.json()
    assert.deepEqual(
        body.digests.map((item: { digestId: string; postCount: number }) => [
            item.digestId,
            item.postCount,
        ]),
        [
            ["d-new", 3],
            ["d-mid", 1],
        ],
    )
    assert.deepEqual(body.digests[0], {
        digestId: "d-new",
        frequency: "daily",
        periodStart: "2026-11-22T12:00:00.000Z",
        periodEnd: "2026-11-23T12:00:00.000Z",
        createdAt: "2026-11-23T12:02:00.000Z",
        postCount: 3,
    })
    assert.ok(body.nextCursor)

    const second = await app.inject({
        method: "GET",
        url: `/digests?limit=2&cursor=${body.nextCursor}`,
        headers: signedIn,
    })
    assert.deepEqual(
        second
            .json()
            .digests.map((item: { digestId: string }) => item.digestId),
        ["d-old"],
    )
    assert.equal(second.json().nextCursor, null)
    const invalid = await app.inject({
        method: "GET",
        url: "/digests?limit=x",
        headers: signedIn,
    })
    assert.equal(invalid.statusCode, 400)
})

test("a Digest is grouped by Source in Digest order with current read, Favorite and Later", async (t) => {
    const app = await start(t)
    const response = await app.inject({
        method: "GET",
        url: "/digests/d-new",
        headers: signedIn,
    })
    assert.equal(response.statusCode, 200)
    const body = response.json()
    assert.equal(body.digest.digestId, "d-new")
    assert.equal(body.digest.postCount, 3)
    assert.equal(body.unreadCount, 2)
    assert.deepEqual(
        body.groups.map(
            (group: {
                source: { rssLink: string }
                posts: { postId: string }[]
            }) => [
                group.source.rssLink,
                group.posts.map((item) => item.postId),
            ],
        ),
        [
            [FEED, ["a", "c"]],
            [SHOW, ["b"]],
        ],
    )
    assert.deepEqual(body.groups[1].source, {
        rssLink: SHOW,
        feedTitle: "Show",
        kind: "podcast",
        imageUrl: "https://images.example/show.jpg",
    })
    assert.deepEqual(body.groups[0].posts[0], {
        postId: "a",
        rssLink: FEED,
        title: "Title a",
        link: "https://example.com/a",
        pubDate: "2026-11-22T10:00:00.000Z",
        content: "<p>a</p>",
        contentSnippet: "Snippet a",
        imageUrl: "https://images.example/a.jpg",
        read: true,
        favoriteAt: "2026-11-23T09:00:00.000Z",
    })
    assert.equal(body.groups[1].posts[0].laterAt, "2026-11-23T10:00:00.000Z")
    assert.equal(body.groups[1].posts[0].read, false)
})

test("a Digest row says when it is a short social Post", async (t) => {
    const account = "https://bsky.app/profile/did:plc:abc"
    const app = await createRouteTestApp(
        t,
        digestRoutes({
            deps: {
                ...featuresOff,
                ...(await testStorage({
                    users: [reader],
                    sources: [
                        new Source({ rssLink: account, lastFetchAt: now }),
                    ],
                    posts: [post("s", account)],
                    digests: [
                        digest("d", "2026-11-23", [
                            { postId: "s", rssLink: account },
                        ]),
                    ],
                })),
            },
            sessionUserId: async () => reader.id,
        }),
    )
    const response = await app.inject({
        method: "GET",
        url: "/digests/d",
        headers: signedIn,
    })
    assert.equal(response.json().groups[0].posts[0].short, true)
})

test("another user's or an unknown Digest is not found", async (t) => {
    const app = await start(t)
    for (const id of ["d-other", "missing"]) {
        const response = await app.inject({
            method: "GET",
            url: `/digests/${id}`,
            headers: signedIn,
        })
        assert.equal(response.statusCode, 404, id)
        assert.equal(response.json().error, "digest-not-found")
    }
})

test("a Digest whose Posts are all muted still lists and opens, empty", async (t) => {
    const repositories = await testStorage({
        users: [reader],
        sources: [
            new Source({ rssLink: FEED, title: "Feed", lastFetchAt: now }),
        ],
        posts: [post("a", FEED)],
        userPosts: [
            new UserPost({
                userId: "u1",
                postId: "a",
                rssLink: FEED,
                readState: "read",
                mute: { kind: "short", at: now },
            }),
        ],
        digests: [digest("d", "2026-11-23", [{ postId: "a", rssLink: FEED }])],
    })
    const app = await createRouteTestApp(
        t,
        digestRoutes({
            deps: { ...featuresOff, ...repositories },
            sessionUserId: async () => reader.id,
        }),
    )
    const get = (url: string) =>
        app.inject({ method: "GET", url, headers: signedIn })
    const history = await get("/digests")
    assert.equal(history.statusCode, 200)
    assert.equal(history.json().digests[0].postCount, 0)
    const opened = await get("/digests/d")
    assert.equal(opened.statusCode, 200)
    assert.deepEqual(opened.json().groups, [])
})
