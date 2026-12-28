import assert from "node:assert/strict"
import { test } from "node:test"
import pg from "pg"
import { retryTimes } from "../../domain/sources/platformHealth.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { Source } from "../../domain/sources/source.js"
import {
    OLDER_POSTS_MAX_FAILURES,
    SourceHistory,
} from "../../domain/sources/sourceHistory.js"
import { telegramChannelLink } from "../../domain/sources/sourceLink.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { migrateWithLock } from "../../infrastructure/db/migrateWithLock.js"
import { retrySourcesCommand } from "../../infrastructure/sources/retrySourcesCommand.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { createScratchDatabase } from "../../test/support/scratchDatabase.js"
import { testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import { crawlSources } from "./crawlSources.js"
import {
    nextPageJob,
    reconcileOlderPosts,
    type OlderPostsPageJob,
} from "./olderPosts.js"
import { refreshStateView } from "./refreshEvents.js"
import { retryPlatform } from "./retryPlatform.js"

const NOW = new Date("2026-12-28T12:00:00Z")
const MINUTE = 60_000
const later = (ms: number) => new Date(NOW.getTime() + ms)
const channels = ["one", "two", "three"].map((name) =>
    telegramChannelLink(`${name}_channel`),
)
const site = "https://example.com/feed"

const source = (rssLink: string, automaticFailures: number) =>
    new Source({
        rssLink,
        lastFetchAt: later(-9 * 24 * 60 * MINUTE),
        refreshState: {
            automaticFailures,
            failures: automaticFailures,
            attemptAt: later(-24 * 60 * MINUTE).getTime(),
            dueAt: later(-12 * 60 * MINUTE).getTime(),
            error: "Provider said 403",
        },
    })

/** A load whose first page failed for good. */
function stopped(rssLink: string) {
    let history = SourceHistory.start(rssLink, later(-9 * 24 * 60 * MINUTE))
    for (let n = 0; n < OLDER_POSTS_MAX_FAILURES; n += 1)
        history = history.fail("403", later(-5 * 24 * 60 * MINUTE))
    return history
}

async function world() {
    const store = await testStorage({
        users: [testUser("ada")],
        sources: [...channels, site].map((link) => source(link, 14)),
        sourceHistories: [stopped(channels[0]!), stopped(site)],
        subscriptions: [...channels, site].map(
            (rssLink) => new Subscription({ userId: "ada", rssLink }),
        ),
    })
    const asked: string[] = []
    const crawl = (now: Date, down = false) =>
        crawlSources(
            {
                ...featuresOff,
                ...store,
                feeds: {
                    async fetch(link) {
                        asked.push(link)
                        if (down)
                            throw new SourceUnavailable("403", 0, false, 403)
                        return { fetchedAt: now, items: [] }
                    },
                },
            },
            { clock: () => now, siteRestMs: 1, onFeedError() {} },
        )
    return { store, asked, crawl }
}

test("retries start a minute apart, and closer when there are many", () => {
    assert.deepEqual(retryTimes(0, NOW), [])
    assert.deepEqual(retryTimes(3, NOW), [
        NOW,
        later(MINUTE),
        later(2 * MINUTE),
    ])
    const many = retryTimes(5000, NOW)
    assert.ok(many.at(-1)! < later(180 * MINUTE))
    assert.ok(many.at(-1)! > later(179 * MINUTE))
})

test("a platform's unreachable Sources are tried again one by one, and no others (#129)", async () => {
    const { store, asked, crawl } = await world()
    await crawl(NOW)
    assert.deepEqual(asked, [])

    assert.deepEqual(await retryPlatform("telegram", store, NOW), {
        sources: 3,
        olderPosts: 1,
    })
    const [first] = await store.sources.listByLinks([channels[0]!])
    assert.equal(
        refreshStateView(first!.refresh.state).error,
        "source-unavailable",
    )
    await crawl(NOW)
    assert.equal(asked.length, 1)
    await crawl(later(2 * MINUTE))
    assert.deepEqual([...asked].sort(), [...channels].sort())

    // Nothing is left to change.
    assert.deepEqual(await retryPlatform("telegram", store, NOW), {
        sources: 0,
        olderPosts: 0,
    })
})

test("a Source that still fails starts over instead of stopping at once", async () => {
    const { store, crawl } = await world()
    await retryPlatform("rss", store, NOW)
    await crawl(NOW, true)
    const { refresh } = (await store.sources.findByLink(site))!
    assert.equal(refresh.unreachable, false)
    assert.equal(refresh.state.failures, 1)
})

test("a stopped load of older Posts goes on from where it stopped", async () => {
    const { store } = await world()
    await retryPlatform("telegram", store, NOW)
    const history = (await store.sourceHistories.find(channels[0]!))!
    assert.equal(history.state, "failed")
    assert.equal(history.failures, 0)
    const queued: OlderPostsPageJob[] = []
    await reconcileOlderPosts({
        ...featuresOff,
        ...store,
        histories: store.sourceHistories,
        readers: { readerFor: () => undefined },
        queue: {
            ...featuresOff.olderPostsQueue,
            async enqueuePage(job) {
                queued.push(job)
            },
        },
        now: () => NOW,
    })
    assert.deepEqual(queued, [nextPageJob(history)])
    const other = await store.sourceHistories.find(site)
    assert.equal(other?.state, "unreachable")
})

test("the command names the platforms when it is given none it knows", async () => {
    for (const name of [undefined, "telegrm"]) {
        const lines: string[] = []
        const done = await retrySourcesCommand(
            name,
            // Unreachable on purpose: connecting would fail the test.
            { DATABASE_URL: "postgres://nobody@127.0.0.1:1/none" },
            (line) => lines.push(line),
        )
        assert.equal(done, false)
        assert.match(lines.join("\n"), /youtube.*telegram.*rss/)
    }
})

test("the command changes the database and says how many", async () => {
    const database = await createScratchDatabase()
    const pool = new pg.Pool({ connectionString: database.url })
    try {
        await migrateWithLock(pool)
        await pool.query(
            `insert into sources (rss_link, platform, last_fetch_at, refresh_state, due_at) values ($1, 'telegram', now(), $2, null)`,
            [channels[0], JSON.stringify({ automaticFailures: 14 })],
        )
        const lines: string[] = []
        assert.equal(
            await retrySourcesCommand(
                "telegram",
                { DATABASE_URL: database.url, PLATFORMS_OFF: "telegram" },
                (line) => lines.push(line),
            ),
            true,
        )
        assert.match(lines[0]!, /^telegram: 1 unreachable Sources and 0 /)
        assert.match(lines[1]!, /switched off/)
        const { rows } = await pool.query("select due_at from sources")
        assert.ok(rows[0].due_at)
    } finally {
        await pool.end()
        await database.drop()
    }
})
