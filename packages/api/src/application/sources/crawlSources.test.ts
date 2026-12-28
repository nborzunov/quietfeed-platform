import assert from "node:assert/strict"
import { test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { replacing, testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import { crawlSources } from "./crawlSources.js"
import { featuresOff } from "../../test/support/featuresOff.js"

test("a crawl stops before the next Source once its signal aborts", async () => {
    const links = ["https://a.example/feed", "https://b.example/feed"]
    const store = await testStorage({
        users: [testUser("ada")],
        sources: links.map(
            (rssLink) => new Source({ rssLink, lastFetchAt: new Date(0) }),
        ),
        subscriptions: links.map(
            (rssLink) =>
                new Subscription({
                    userId: "ada",
                    rssLink,
                    subscribedAt: new Date(0),
                }),
        ),
    })
    const shutdown = new AbortController()
    const fetched: string[] = []
    const feeds = {
        fetch: async (rssLink: string) => {
            fetched.push(rssLink)
            shutdown.abort()
            throw new Error("offline")
        },
    }

    await crawlSources(
        { ...featuresOff, ...store, feeds },
        { signal: shutdown.signal, sitesAtOnce: 1, onFeedError: () => {} },
    )

    assert.deepEqual(fetched, [links[0]])
})

/** Followed Sources at these links, and a feed reader that `answer` decides on. */
async function crawlOf(
    links: string[],
    answer: (rssLink: string) => Promise<void>,
) {
    const store = await testStorage({
        users: [testUser("ada")],
        sources: links.map(
            (rssLink) => new Source({ rssLink, lastFetchAt: new Date(0) }),
        ),
        subscriptions: links.map(
            (rssLink) =>
                new Subscription({
                    userId: "ada",
                    rssLink,
                    subscribedAt: new Date(0),
                }),
        ),
    })
    const active = new Set<string>()
    const together = { most: 0, sameSite: false }
    const checked: string[] = []
    const errors: string[] = []
    const feeds = {
        fetch: async (rssLink: string) => {
            const { host } = new URL(rssLink)
            together.sameSite ||= active.has(host)
            active.add(host)
            together.most = Math.max(together.most, active.size)
            try {
                await answer(rssLink)
            } finally {
                active.delete(host)
            }
            checked.push(rssLink)
            return { title: rssLink, fetchedAt: new Date(), items: [] }
        },
    }
    return {
        store,
        together,
        checked,
        errors,
        crawl: (options: Partial<Parameters<typeof crawlSources>[1]> = {}) =>
            crawlSources(
                { ...featuresOff, ...store, feeds },
                {
                    siteRestMs: 1,
                    onFeedError: (rssLink) => errors.push(rssLink),
                    ...options,
                },
            ),
    }
}

test("a crawl checks several sites at once, but never two Sources of one site", async () => {
    const links = Array.from({ length: 24 }, (_, index) =>
        // Half on one site, which must not take every place.
        index % 2
            ? `https://many.example/${index}`
            : `https://site${index}.example/feed`,
    )
    // The first checks wait for each other, however slowly they start.
    const four = Promise.withResolvers<void>()
    let started = 0
    const { crawl, checked, together } = await crawlOf(links, async () => {
        if (++started === 4) four.resolve()
        await Promise.race([
            four.promise,
            sleep(5_000, undefined, { ref: false }),
        ])
        // Long enough for a fifth to show, if the crawl allowed one.
        await sleep(20)
    })
    await crawl({ sitesAtOnce: 4 })
    assert.deepEqual([...checked].sort(), [...links].sort())
    assert.equal(together.most, 4)
    assert.equal(together.sameSite, false)
})

test("a site that hangs holds up only its own Sources", async () => {
    const links = [
        "https://hangs.example/1",
        "https://hangs.example/2",
        ...Array.from({ length: 10 }, (_, i) => `https://ok${i}.example/feed`),
    ]
    const hanging = Promise.withResolvers<void>()
    const { crawl, checked } = await crawlOf(links, async (rssLink) => {
        if (rssLink === links[0]) await hanging.promise
    })
    const done = crawl({ sitesAtOnce: 2 })
    while (checked.length < 10) await sleep(5)
    assert.ok(checked.every((link) => link.includes("ok")))
    hanging.resolve()
    await done
    assert.equal(checked.length, links.length)
})

test("a crawl leaves the other Sources of a site alone once it asks for a wait", async () => {
    const links = [
        "https://strict.example/1",
        "https://strict.example/2",
        "https://ok.example/feed",
    ]
    const asked: string[] = []
    const { crawl, store, checked, errors } = await crawlOf(
        links,
        async (rssLink) => {
            asked.push(rssLink)
            if (rssLink.includes("strict"))
                throw new SourceUnavailable(
                    "slow down",
                    Date.now() + 60_000,
                    false,
                    429,
                )
        },
    )
    await crawl()
    assert.deepEqual(errors, [links[0]])
    assert.deepEqual(checked, [links[2]])
    assert.deepEqual(asked.sort(), [links[2], links[0]].sort())
    // It had no failure of its own.
    const second = await store.sources.findByLink(links[1]!)
    assert.equal(second?.refresh.state.failures, undefined)
})

test("a Source whose outcome cannot be stored does not keep a crawl going", async () => {
    const link = "https://a.example/feed"
    const { store } = await crawlOf([link], async () => {})
    let tries = 0
    const sources = replacing(store.sources, {
        async findByLink() {
            tries += 1
            throw new Error("storage is down")
        },
    })
    await crawlSources(
        {
            ...featuresOff,
            ...store,
            sources,
            feeds: { fetch: () => assert.fail("never read") },
        },
        { siteRestMs: 1, onFeedError() {} },
    )
    assert.equal(tries, 1)
})

test("a big site is asked again as soon as it has rested, however many others are due", async () => {
    // More than one reading of the due Sources gives of one site.
    const big = Array.from({ length: 15 }, (_, n) => `https://big.example/${n}`)
    const small = Array.from(
        { length: 150 },
        (_, n) => `https://small${n}.example/feed`,
    )
    const { crawl, checked } = await crawlOf([...big, ...small], () =>
        sleep(10),
    )
    await crawl({ sitesAtOnce: 2, siteRestMs: 10 })
    const last = checked.indexOf(checked.findLast((l) => big.includes(l))!)
    assert.ok(last < 100, `the big site's last Source was number ${last}`)
})

test("a site's rest leaves its place to another site", async () => {
    const links = Array.from({ length: 6 }, (_, n) => `https://s${n}.example/f`)
    const { crawl, checked } = await crawlOf(links, async () => {})
    const done = crawl({ sitesAtOnce: 1, siteRestMs: 2_000 })
    await sleep(1_000)
    assert.equal(checked.length, links.length)
    await done
})

test("a crawl that cannot read what is due still waits for the checks it started", async () => {
    const links = ["https://a.example/feed", "https://b.example/feed"]
    const answer = Promise.withResolvers<void>()
    const { store } = await crawlOf(links, async () => {})
    let reads = 0
    let finished = 0
    const sources = replacing(store.sources, {
        listDue: async (now, options) => {
            reads += 1
            if (reads === 1) return store.sources.listDue(now, options)
            answer.resolve()
            throw new Error("storage is down")
        },
    })
    const crawled = crawlSources(
        {
            ...featuresOff,
            ...store,
            sources,
            feeds: {
                async fetch() {
                    await answer.promise
                    await sleep(50)
                    finished += 1
                    return { fetchedAt: new Date(), items: [] }
                },
            },
        },
        { siteRestMs: 1, onFeedError() {} },
    )
    await assert.rejects(crawled, /storage is down/)
    assert.equal(finished, links.length)
})

test("a Source that may not be checked is no longer listed as due", async () => {
    const link = "https://a.example/feed"
    const { store } = await crawlOf([link], async () => {})
    // As the version before `due_at` leaves one that it stopped trying.
    const sources = replacing(store.sources, {
        findByLink: async () =>
            new Source({
                rssLink: link,
                lastFetchAt: new Date(1),
                refreshState: { dueAt: 1, automaticFailures: 14 },
            }),
    })
    const feeds = { fetch: () => assert.fail("never read") }
    await crawlSources(
        { ...featuresOff, ...store, sources, feeds },
        { siteRestMs: 1, onFeedError() {} },
    )
    const due = await store.sources.listDue(new Date(), {
        limit: 10,
        perSite: 10,
    })
    assert.deepEqual(due, [])
})
