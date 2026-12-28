import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { resolveSourceLink } from "../application/sources/resolveSourceLink.js"
import { Post } from "../domain/posts/post.js"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { UserPost } from "../domain/userPosts/userPost.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"
import { featuresOff } from "../test/support/featuresOff.js"

const rssLink = "https://www.youtube.com/feeds/videos.xml?channel_id=c"

async function start(t: TestContext) {
    const repositories = await testStorage({
        users: [testUser("u1")],
        sources: [
            new Source({ rssLink, kind: "video", lastFetchAt: new Date() }),
        ],
        posts: [
            new Post({
                id: "v",
                rssLink,
                title: "A video",
                link: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
                content: "",
                contentSnippet: "",
                summary: "",
            }),
        ],
        subscriptions: [new Subscription({ userId: "u1", rssLink })],
        userPosts: [
            new UserPost({
                userId: "u1",
                postId: "v",
                rssLink,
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
                throw new Error("Saving a position fetches nothing")
            },
        },
    }
    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, async (token) =>
            token === "valid" ? "u1" : undefined,
        ),
    )
    const save = (body: Record<string, unknown>) =>
        app.inject({
            method: "POST",
            url: "/feed/items/playback",
            headers: { cookie: "session=valid" },
            payload: { userId: "u1", postId: "v", ...body },
        })
    return { save, repositories }
}

test("saving a position answers with the read state and the saved position", async (t) => {
    const { save, repositories } = await start(t)
    const response = await save({ position: 120, duration: 600 })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), {
        ok: true,
        postId: "v",
        read: false,
        finished: false,
        playback: { position: 120, duration: 600 },
    })
    const finished = await save({ position: 560, duration: 600 })
    assert.equal(finished.json().read, true)
    assert.equal(finished.json().finished, true)
    // Saving on past the end of a read Post does not finish it again.
    const after = await save({ position: 580, duration: 600 })
    assert.deepEqual([after.json().read, after.json().finished], [true, false])
    assert.equal(
        (await repositories.userPosts.find("u1", "v"))?.readState,
        "read",
    )
})

test("a position outside the duration, fractions and unknown Posts are refused", async (t) => {
    const { save } = await start(t)
    assert.equal((await save({ position: 700, duration: 600 })).statusCode, 400)
    assert.equal((await save({ position: 1.5, duration: 600 })).statusCode, 400)
    assert.equal((await save({ position: 1, duration: 0 })).statusCode, 400)
    assert.equal(
        (await save({ postId: "missing", position: 1, duration: 6 }))
            .statusCode,
        404,
    )
    assert.equal(
        (await save({ userId: "u2", position: 1, duration: 6 })).statusCode,
        403,
    )
})
