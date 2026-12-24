import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { olderPostsHook } from "../application/sources/olderPosts.js"
import type { OlderPostsPageJob } from "../application/sources/olderPosts.js"
import { resolveSourceLink } from "../application/sources/resolveSourceLink.js"
import { Source } from "../domain/sources/source.js"
import { SourceHistory } from "../domain/sources/sourceHistory.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"
import { featuresOff } from "../test/support/featuresOff.js"

const loading =
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCaaaaaaaaaaaaaaaaaaaaaa"
const done =
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCbbbbbbbbbbbbbbbbbbbbbb"
const startedAt = new Date("2026-12-08T10:00:00Z")

async function start(t: TestContext) {
    const repositories = await testStorage({
        users: [testUser("u1")],
        sources: [loading, done].map(
            (rssLink) =>
                new Source({ rssLink, kind: "video", lastFetchAt: startedAt }),
        ),
        subscriptions: [loading, done].map(
            (rssLink) => new Subscription({ userId: "u1", rssLink }),
        ),
        sourceHistories: [
            SourceHistory.start(loading, startedAt),
            SourceHistory.start(done, startedAt).fail("gone", startedAt),
        ],
    })
    const hurried: OlderPostsPageJob[] = []
    const deps: FeedDeps = {
        ...featuresOff,
        ...repositories,
        now: () => startedAt,
        sourceLinks: { resolve: resolveSourceLink },
        feeds: {
            async fetch() {
                throw new Error("Reaching the end fetches nothing")
            },
        },
        olderPosts: olderPostsHook({
            histories: repositories.sourceHistories,
            subscriptions: repositories.subscriptions,
            readers: { readerFor: () => undefined },
            queue: {
                async enqueuePage() {},
                async pageFailed() {
                    return false
                },
                async hurryPage(job) {
                    hurried.push(job)
                },
            },
            events: featuresOff.events,
            log: featuresOff.log,
            now: () => startedAt,
        }),
    }
    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, async (token) =>
            token === "valid" ? "u1" : undefined,
        ),
    )
    const reachEnd = (body: Record<string, unknown>) =>
        app.inject({
            method: "POST",
            url: "/feed/posts/end",
            headers: { cookie: "session=valid" },
            payload: { userId: "u1", ...body },
        })
    return { reachEnd, hurried, repositories }
}

test("the end of a Subscription's list moves its next page of older Posts ahead", async (t) => {
    const { reachEnd, hurried } = await start(t)
    const response = await reachEnd({ list: "subscription", rssLink: loading })

    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true, loading: [loading] })
    assert.deepEqual(hurried, [
        { rssLink: loading, load: startedAt.getTime(), page: 0 },
    ])
})

test("the end of a Topic's list moves ahead each of its Sources still loading", async (t) => {
    const { reachEnd, hurried, repositories } = await start(t)
    const tree = await repositories.topics.load("u1")
    await repositories.topics.save(
        tree,
        tree
            .createTopic({ id: "watch", name: "Watch" })
            .moveSubscription(loading, { parentId: "watch" })
            .moveSubscription(done, { parentId: "watch" }),
    )

    const response = await reachEnd({ list: "topic", topicId: "watch" })

    assert.deepEqual(response.json(), { ok: true, loading: [loading] })
    assert.deepEqual(
        hurried.map((job) => job.rssLink),
        [loading],
    )
})

test("a Source the reader does not follow, or another reader's list, is refused", async (t) => {
    const { reachEnd, hurried } = await start(t)
    const other = await reachEnd({
        list: "subscription",
        rssLink: "https://example.com/not-followed.xml",
    })
    assert.equal(other.statusCode, 400)
    const forbidden = await reachEnd({
        userId: "u2",
        list: "subscription",
        rssLink: loading,
    })
    assert.equal(forbidden.statusCode, 403)
    const missing = await reachEnd({ list: "subscription" })
    assert.equal(missing.statusCode, 400)
    assert.deepEqual(hurried, [])
})
