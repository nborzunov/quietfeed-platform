import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { resolveSourceLink } from "../application/sources/resolveSourceLink.js"
import { Post } from "../domain/posts/post.js"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { UserPost } from "../domain/userPosts/userPost.js"
import { User } from "../domain/users/user.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { testStorage } from "../test/support/testStorage.js"
import { feedRoutes } from "./feed.js"
import { featuresOff } from "../test/support/featuresOff.js"

/*
 * What Refresh and the Favorite and Later toggles put on the wire: dates as ISO
 * text, a missing timestamp left out.
 */

const rssLink = "https://news.example/feed"
const fetchedAt = new Date("2026-11-23T10:00:00.000Z")

async function start(t: TestContext) {
    const app = await createRouteTestApp(
        t,
        feedRoutes(
            {
                ...featuresOff,
                now: () => fetchedAt,
                ...(await testStorage({
                    users: [
                        new User({
                            id: "ada",
                            email: "ada@example.com",
                            createdAt: new Date(0),
                        }),
                    ],
                    sources: [
                        new Source({ rssLink, lastFetchAt: new Date(0) }),
                    ],
                    subscriptions: [
                        new Subscription({ userId: "ada", rssLink }),
                    ],
                    posts: [
                        new Post({
                            id: "post-1",
                            rssLink,
                            title: "First",
                            link: "https://news.example/posts/1",
                            content: "",
                            contentSnippet: "",
                            summary: "",
                        }),
                    ],
                    userPosts: [
                        new UserPost({
                            userId: "ada",
                            postId: "post-1",
                            rssLink,
                            readState: "unread",
                        }),
                    ],
                })),
                sourceLinks: { resolve: resolveSourceLink },
                feeds: {
                    fetch: async () => ({
                        title: "News",
                        fetchedAt,
                        items: [],
                    }),
                },
            },
            async () => "ada",
        ),
    )
    return async (url: string, payload: Record<string, unknown>) => {
        const response = await app.inject({
            method: "POST",
            url,
            cookies: { session: "token" },
            payload: { userId: "ada", ...payload },
        })
        assert.equal(response.statusCode, 200, response.body)
        return response.json()
    }
}

test("Refresh answers with the fetch time and the refresh state", async (t) => {
    const post = await start(t)
    const { refresh, ...body } = await post("/feed/refresh", {
        rawRssLink: rssLink,
    })
    assert.deepEqual(body, { ok: true, lastFetchAt: fetchedAt.toISOString() })
    assert.deepEqual(Object.keys(refresh).sort(), ["dueAt", "manualAt"])
    assert.equal(typeof refresh.dueAt, "number")
    assert.equal(typeof refresh.manualAt, "number")
})

test("a collection toggle answers with only the timestamps that are set", async (t) => {
    const post = await start(t)
    const toggle = (collection: string) =>
        post("/feed/items/collection", { postId: "post-1", collection })

    const favorite = await toggle("favorite")
    assert.deepEqual(Object.keys(favorite).sort(), [
        "favoriteAt",
        "ok",
        "postId",
    ])
    assert.equal(favorite.postId, "post-1")
    assert.equal(
        new Date(favorite.favoriteAt).toISOString(),
        favorite.favoriteAt,
    )

    const both = await toggle("later")
    assert.equal(both.favoriteAt, favorite.favoriteAt)
    assert.equal(new Date(both.laterAt).toISOString(), both.laterAt)

    const later = await toggle("favorite")
    assert.deepEqual(later, {
        ok: true,
        postId: "post-1",
        laterAt: both.laterAt,
    })
})
