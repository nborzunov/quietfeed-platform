import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { resolveSourceLink } from "../application/sources/resolveSourceLink.js"
import { Source } from "../domain/sources/source.js"
import { SourceHistory } from "../domain/sources/sourceHistory.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { memoryRepositories } from "../test/support/memoryRepositories.js"
import { feedRoutes, type FeedDeps } from "./feed.js"

const channel = (id: string) =>
    `https://www.youtube.com/feeds/videos.xml?channel_id=UC${id.repeat(22)}`
const failed = channel("a")
const capped = channel("b")
const never = channel("c")
const startedAt = new Date("2026-12-08T10:00:00Z")

async function start(t: TestContext, olderPostsCap?: number) {
    const full = new SourceHistory({
        rssLink: capped,
        state: "capped",
        pages: 20,
        loaded: 1_000,
        startedAt,
        updatedAt: startedAt,
    })
    const repositories = memoryRepositories({
        sources: [failed, capped, never].map(
            (rssLink) =>
                new Source({ rssLink, kind: "video", lastFetchAt: startedAt }),
        ),
        subscriptions: [failed, capped, never].map(
            (rssLink) => new Subscription({ userId: "u1", rssLink }),
        ),
        sourceHistories: [
            SourceHistory.start(failed, startedAt).fail("quota", startedAt),
            full,
        ],
    })
    const deps: FeedDeps = {
        ...repositories,
        sourceLinks: { resolve: resolveSourceLink },
        feeds: {
            async fetch() {
                throw new Error("Reading the feed list fetches nothing")
            },
        },
        ...(olderPostsCap !== undefined ? { olderPostsCap } : {}),
    }
    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, async (token) =>
            token === "valid" ? "u1" : undefined,
        ),
    )
    const response = await app.inject({
        method: "GET",
        url: "/feed?userId=u1",
        headers: { cookie: "session=valid" },
    })
    assert.equal(response.statusCode, 200)
    const body = response.json() as {
        feeds: {
            rssLink: string
            olderPosts?: string
            olderPostsCap?: number
            refresh?: { error?: string; retryAt?: number }
        }[]
    }
    return new Map(body.feeds.map((feed) => [feed.rssLink, feed]))
}

test("GET /feed says which Sources failed or stopped at the cap, with the configured cap", async (t) => {
    const feeds = await start(t, 250)

    assert.equal(feeds.get(failed)?.olderPosts, "failed")
    assert.equal(feeds.get(failed)?.olderPostsCap, 250)
    assert.equal(feeds.get(capped)?.olderPosts, "capped")
    assert.equal(feeds.get(capped)?.olderPostsCap, 250)
    // A failed load is no polling error: the Source shows no refresh failure.
    assert.equal(feeds.get(failed)?.refresh?.error, undefined)
    assert.equal(feeds.get(failed)?.refresh?.retryAt, undefined)
    // A Source that never loaded older Posts shows neither.
    assert.equal(feeds.get(never)?.olderPosts, undefined)
    assert.equal(feeds.get(never)?.olderPostsCap, undefined)
})

test("GET /feed falls back to the default cap of 1,000", async (t) => {
    const feeds = await start(t)
    assert.equal(feeds.get(capped)?.olderPostsCap, 1_000)
})
