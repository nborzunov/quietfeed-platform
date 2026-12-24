import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { resolveSourceLink } from "../application/sources/resolveSourceLink.js"
import { Source } from "../domain/sources/source.js"
import { SourceHistory } from "../domain/sources/sourceHistory.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"
import { featuresOff } from "../test/support/featuresOff.js"

const channel = (id: string) =>
    `https://www.youtube.com/feeds/videos.xml?channel_id=UC${id.repeat(22)}`
const failed = channel("a")
const complete = channel("b")
const never = channel("c")
const startedAt = new Date("2026-12-08T10:00:00Z")

async function start(t: TestContext) {
    const whole = new SourceHistory({
        rssLink: complete,
        state: "complete",
        pages: 25,
        loaded: 1_250,
        startedAt,
        updatedAt: startedAt,
    })
    const repositories = await testStorage({
        users: [testUser("u1")],
        sources: [failed, complete, never].map(
            (rssLink) =>
                new Source({ rssLink, kind: "video", lastFetchAt: startedAt }),
        ),
        subscriptions: [failed, complete, never].map(
            (rssLink) => new Subscription({ userId: "u1", rssLink }),
        ),
        sourceHistories: [
            SourceHistory.start(failed, startedAt).fail("quota", startedAt),
            whole,
        ],
    })
    const deps: FeedDeps = {
        ...featuresOff,
        ...repositories,
        now: () => startedAt,
        sourceLinks: { resolve: resolveSourceLink },
        feeds: {
            async fetch() {
                throw new Error("Reading the feed list fetches nothing")
            },
        },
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
            olderPostsCap?: unknown
            refresh?: { error?: string; retryAt?: number }
        }[]
    }
    return new Map(body.feeds.map((feed) => [feed.rssLink, feed]))
}

test("GET /feed says which Sources failed or loaded their whole history, with no cap (#77)", async (t) => {
    const feeds = await start(t)

    assert.equal(feeds.get(failed)?.olderPosts, "failed")
    assert.equal(feeds.get(complete)?.olderPosts, "complete")
    // There is no cap to report.
    for (const feed of feeds.values())
        assert.equal("olderPostsCap" in feed, false)
    // A failed load is no polling error: the Source shows no refresh failure.
    assert.equal(feeds.get(failed)?.refresh?.error, undefined)
    assert.equal(feeds.get(failed)?.refresh?.retryAt, undefined)
    // A Source that never loaded older Posts shows nothing.
    assert.equal(feeds.get(never)?.olderPosts, undefined)
})
