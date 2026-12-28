import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { olderPostsHook } from "../application/sources/olderPosts.js"
import { resolveSourceLink } from "../application/sources/resolveSourceLink.js"
import { Source } from "../domain/sources/source.js"
import { SourceHistory } from "../domain/sources/sourceHistory.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { pageQueue } from "../test/support/olderPostsLoad.js"
import { testQueues } from "../test/support/testQueues.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"
import { featuresOff } from "../test/support/featuresOff.js"

const loading =
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCaaaaaaaaaaaaaaaaaaaaaa"
const done =
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCbbbbbbbbbbbbbbbbbbbbbb"
const OTHER = "https://example.com/other.xml"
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
    const { queue, waitingPages } = pageQueue(await testQueues())
    // Another Source's page is next, then the one the reader waits for.
    for (const rssLink of [OTHER, loading])
        await queue.enqueuePage({ rssLink, load: startedAt.getTime(), page: 0 })
    const waiting = async () =>
        (await waitingPages()).map((page) => page.rssLink)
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
            platformsOff: featuresOff.platformsOff,
            queue,
            transaction: repositories.transaction,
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
    return { reachEnd, waiting, repositories }
}

test("the end of a Subscription's list moves its next page of older Posts ahead", async (t) => {
    const { reachEnd, waiting } = await start(t)
    const response = await reachEnd({ list: "subscription", rssLink: loading })

    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true, loading: [loading] })
    assert.deepEqual(await waiting(), [loading, OTHER])
})

test("the end of a Topic's list moves ahead each of its Sources still loading", async (t) => {
    const { reachEnd, waiting, repositories } = await start(t)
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
    assert.deepEqual(await waiting(), [loading, OTHER])
})

test("a Source the reader does not follow, or another reader's list, is refused", async (t) => {
    const { reachEnd, waiting } = await start(t)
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
    assert.deepEqual(await waiting(), [OTHER, loading])
})

test("Refresh continues a stopped load of older Posts once the Source answers", async (t) => {
    const retried: string[] = []
    let down = true
    const repositories = await testStorage({
        users: [testUser("u1")],
        sources: [new Source({ rssLink: done, lastFetchAt: startedAt })],
        subscriptions: [new Subscription({ userId: "u1", rssLink: done })],
    })
    const app = await createRouteTestApp(
        t,
        feedRoutes(
            {
                ...featuresOff,
                ...repositories,
                now: () => new Date(),
                sourceLinks: { resolve: resolveSourceLink },
                feeds: {
                    async fetch() {
                        if (down) throw new Error("down")
                        return { fetchedAt: startedAt, items: [] }
                    },
                },
                olderPosts: {
                    record: async () => undefined,
                    announce: async () => {},
                    hurry: async () => [],
                    async retry(rssLink) {
                        retried.push(rssLink)
                    },
                },
            },
            async () => "u1",
        ),
    )
    const refresh = () =>
        app.inject({
            method: "POST",
            url: "/feed/refresh",
            headers: { cookie: "session=valid" },
            payload: { userId: "u1", rawRssLink: done },
        })
    assert.notEqual((await refresh()).statusCode, 200)
    assert.deepEqual(retried, [])
    // The cooldown answers without asking the Source, which is still down.
    assert.equal((await refresh()).statusCode, 200)
    assert.deepEqual(retried, [])
    down = false
    const source = (await repositories.sources.findByLink(done))!
    // The manual cooldown is over.
    await repositories.sources.save(new Source({ ...source, refreshState: {} }))
    assert.equal((await refresh()).statusCode, 200)
    assert.deepEqual(retried, [done])
    // Within the cooldown nothing is asked, so nothing is retried either.
    assert.equal((await refresh()).statusCode, 200)
    assert.deepEqual(retried, [done])
})

test("Refresh leaves older Posts alone while the platform asks for a wait", async (t) => {
    const retried: string[] = []
    const app = await createRouteTestApp(
        t,
        feedRoutes(
            {
                ...featuresOff,
                now: () => new Date(),
                ...(await testStorage({
                    users: [testUser("u1")],
                    sources: [
                        new Source({ rssLink: done, lastFetchAt: startedAt }),
                    ],
                    subscriptions: [
                        new Subscription({ userId: "u1", rssLink: done }),
                    ],
                })),
                sourceLinks: { resolve: resolveSourceLink },
                feeds: {
                    fetch: async () => ({
                        fetchedAt: startedAt,
                        items: [],
                        retryAt: Date.now() + 3_600_000,
                    }),
                },
                olderPosts: {
                    record: async () => undefined,
                    announce: async () => {},
                    hurry: async () => [],
                    async retry(rssLink) {
                        retried.push(rssLink)
                    },
                },
            },
            async () => "u1",
        ),
    )
    const response = await app.inject({
        method: "POST",
        url: "/feed/refresh",
        headers: { cookie: "session=valid" },
        payload: { userId: "u1", rawRssLink: done },
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(retried, [])
})
