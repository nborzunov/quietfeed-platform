import assert from "node:assert/strict"
import { test } from "node:test"
import { Source } from "../../domain/sources/source.js"
import { RssFeedFetcher } from "../../infrastructure/rss/rssFeedFetcher.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { replacing, testStorage } from "../../test/support/testStorage.js"
import { refreshSource } from "./refreshSource.js"

const LINK = "http://127.0.0.1:9/feed"
const START = new Date("2026-12-28T09:00:00Z")
const hours = (count: number) => new Date(+START + count * 3_600_000)

/** A followed feed and what its polls cost. */
async function followedFeed(etag: boolean) {
    const storage = await testStorage({
        sources: [new Source({ rssLink: LINK, lastFetchAt: new Date(1) })],
    })
    const seen = { whole: 0, unchanged: 0, saves: 0 }
    const feed = { titles: ["First"] }
    const posts = replacing(storage.posts, {
        saveAll(input) {
            seen.saves += 1
            return storage.posts.saveAll(input)
        },
    })
    const reader = RssFeedFetcher.guarded(
        new Set(["127.0.0.1:9"]),
        "test",
        undefined,
        async (_input, init) => {
            const version = `"${feed.titles.join()}"`
            const known = new Headers(init?.headers).get("if-none-match")
            if (etag && known === version) {
                seen.unchanged += 1
                return new Response(null, { status: 304 })
            }
            seen.whole += 1
            const items = feed.titles.map(
                (title) =>
                    `<item><guid>${title}</guid><title>${title}</title></item>`,
            )
            return new Response(
                `<rss version="2.0"><channel><title>Feed</title>${items.join("")}</channel></rss>`,
                { headers: etag ? { etag: version } : {} },
            )
        },
    )
    const deps = { ...featuresOff, ...storage, posts, feeds: reader }
    return {
        storage,
        seen,
        feed,
        poll: (now: Date, mode: "automatic" | "manual" = "automatic") =>
            refreshSource(LINK, deps, mode, now),
        source: async () => (await storage.sources.findByLink(LINK))!,
    }
}

for (const etag of [true, false])
    test(`a check that finds nothing new writes no Posts, ${etag ? "with" : "without"} an ETag`, async () => {
        const { seen, feed, poll, source, storage } = await followedFeed(etag)
        await poll(START)
        assert.deepEqual(seen, { whole: 1, unchanged: 0, saves: 1 })

        await poll(hours(1))
        assert.deepEqual(
            seen,
            etag
                ? { whole: 1, unchanged: 1, saves: 1 }
                : { whole: 2, unchanged: 0, saves: 1 },
        )
        // A successful check all the same: it backs off and is not a failure.
        const { refresh, title, lastFetchAt } = await source()
        assert.equal(refresh.state.emptyCount, 1)
        assert.equal(refresh.state.error, undefined)
        assert.equal(title, "Feed")
        assert.ok(+lastFetchAt >= +hours(1))
        // A reader who asks still gets the Posts.
        assert.deepEqual(
            (await poll(hours(2), "manual")).map((post) => post.title),
            ["First"],
        )

        feed.titles.unshift("Second")
        await poll(hours(5))
        assert.equal(seen.saves, 2)
        assert.equal((await storage.posts.listByLink(LINK)).length, 2)
    })

test("the whole answer is read once a day, whatever the site says", async () => {
    const { seen, poll } = await followedFeed(true)
    await poll(START)
    await poll(hours(23))
    assert.equal(seen.whole, 1)
    await poll(hours(24 + 12))
    assert.equal(seen.whole, 2)
})
