import assert from "node:assert/strict"
import { test } from "node:test"
import {
    SourceUnavailable,
    UNREACHABLE_AFTER_FAILURES,
} from "../../domain/sources/refreshPolicy.js"
import { PrivateProfile, Source } from "../../domain/sources/source.js"
import { telegramChannelLink } from "../../domain/sources/sourceLink.js"
import { UnreadableAnswer } from "../../infrastructure/platforms/readAnswer.js"
import { RssFeedFetcher } from "../../infrastructure/rss/rssFeedFetcher.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { replacing, testStorage } from "../../test/support/testStorage.js"
import { refreshStateView } from "./refreshEvents.js"
import {
    InvalidRssLink,
    refreshPostsAndSource,
    refreshSource,
} from "./refreshSource.js"

const rssLink = "https://example.com/feed"

test("the crawl stops asking a Source that keeps failing until a reader refreshes it", async () => {
    let now = new Date("2026-11-18T12:00:00Z")
    const store = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: now })],
    })
    let calls = 0
    let down = true
    const deps = {
        ...featuresOff,
        ...store,
        feeds: {
            async fetch() {
                calls += 1
                if (down)
                    throw new SourceUnavailable(
                        "Provider unavailable (503)",
                        undefined,
                        false,
                        503,
                    )
                return { title: "Back", fetchedAt: now, items: [] }
            },
        },
    }
    const state = async () =>
        (await store.sources.findByLink(rssLink))!.refresh.state
    const crawlForDays = async (days: number) => {
        const end = now.getTime() + days * 24 * 60 * 60 * 1000
        for (; now.getTime() < end; now = new Date(now.getTime() + 900_000))
            await refreshSource(rssLink, deps, "automatic", now).catch(() => {})
    }

    await crawlForDays(10)
    assert.equal(calls, 14)
    const stopped = refreshStateView(await state())
    assert.equal(stopped.error, "source-unreachable")
    assert.equal(stopped.dueAt, undefined)

    await assert.rejects(refreshSource(rssLink, deps, "manual", now))
    assert.equal(calls, 15)
    await crawlForDays(2)
    assert.equal(calls, 15)

    down = false
    await refreshSource(rssLink, deps, "manual", now)
    assert.equal(refreshStateView(await state()).error, undefined)
    await crawlForDays(1)
    assert.ok(calls > 17)
})

test("a removed Source keeps saying so once the app stops checking it", () => {
    assert.deepEqual(
        refreshStateView({
            error: "Source was not found",
            removed: true,
            dueAt: 1,
            automaticFailures: UNREACHABLE_AFTER_FAILURES,
        }),
        { error: "source-removed" },
    )
})

/** Polls the Sources every 15 minutes for `days`; each fails as `fail` says. */
async function pollFor(
    days: number,
    fail: (link: string, day: number) => Error | undefined,
    links = [rssLink, "https://example.org/feed"],
) {
    const start = Date.parse("2026-11-18T12:00:00Z")
    let now = start
    const store = await testStorage({
        sources: links.map(
            (link) => new Source({ rssLink: link, lastFetchAt: new Date(now) }),
        ),
    })
    const deps = {
        ...featuresOff,
        ...store,
        feeds: {
            async fetch(link: string) {
                const error = fail(link, (now - start) / 86_400_000)
                if (error) throw error
                return { fetchedAt: new Date(now), items: [] }
            },
        },
    }
    for (; now < start + days * 86_400_000; now += 900_000)
        for (const link of links)
            await refreshSource(link, deps, "automatic", new Date(now)).catch(
                () => {},
            )
    return async (link = rssLink) =>
        refreshStateView((await store.sources.findByLink(link))!.refresh.state)
            .error
}

test("when nothing can be reached the failures are ours: polling resumes by itself", async () => {
    const offline = () => new SourceUnavailable("Provider could not be reached")
    const during = await pollFor(10, offline)
    assert.equal(await during(), "source-unavailable")
    const after = await pollFor(11, (_link, day) =>
        day < 10 ? offline() : undefined,
    )
    assert.equal(await after(), undefined)
    assert.equal(await after("https://example.org/feed"), undefined)
})

test("a Source that gives no answer while others do becomes unreachable", async () => {
    const error = await pollFor(12, (link) =>
        link === rssLink ? new InvalidRssLink() : undefined,
    )
    assert.equal(await error(), "source-unreachable")
})

test("a failure to store what a Source sent never counts against it", async () => {
    const store = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: new Date(0) })],
    })
    let now = Date.parse("2026-11-18T12:00:00Z")
    const deps = {
        ...featuresOff,
        ...store,
        posts: replacing(store.posts, {
            storedIds: async () => {
                throw new Error("database is down")
            },
        }),
        feeds: { fetch: async () => ({ fetchedAt: new Date(now), items: [] }) },
    }
    for (let index = 0; index < 1000; index += 1, now += 900_000)
        await refreshSource(rssLink, deps, "automatic", new Date(now)).catch(
            () => {},
        )
    const source = await store.sources.findByLink(rssLink)
    assert.equal(source?.refresh.unreachable, false)
})

test("the only Source of an install still becomes unreachable when its answers are unreadable", async () => {
    const store = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: new Date(0) })],
    })
    const deps = {
        ...featuresOff,
        ...store,
        feeds: new RssFeedFetcher(async () => new Response("not a feed")),
    }
    const start = Date.parse("2026-11-18T12:00:00Z")
    for (let now = start; now < start + 10 * 86_400_000; now += 900_000)
        await refreshSource(rssLink, deps, "automatic", new Date(now)).catch(
            () => {},
        )
    const source = await store.sources.findByLink(rssLink)
    assert.equal(source?.refresh.unreachable, true)
})

test("a reader's refresh that joined another instance's run reports the Source as refreshed", async () => {
    const run = async (error?: string) => {
        const store = await testStorage({
            sources: [
                new Source({
                    rssLink,
                    lastFetchAt: new Date(),
                    ...(error ? { refreshState: { error } } : {}),
                }),
            ],
        })
        const sources = replacing(store.sources, {
            // Another instance held the lock and has just finished.
            serializeRefresh: <T>(
                _link: string,
                work: (overlapped?: boolean) => Promise<T>,
            ) => work(true),
        })
        const feeds = {
            async fetch(): Promise<never> {
                throw new Error("not asked")
            },
        }
        return refreshPostsAndSource(
            rssLink,
            { ...featuresOff, ...store, sources, feeds },
            "manual",
        )
    }
    assert.equal((await run()).refreshed, true)
    assert.equal((await run("down")).refreshed, false)
})

const refused = () =>
    new SourceUnavailable("Provider answered 403", undefined, false, 403)
const channels = ["one", "two", "three"].map(telegramChannelLink)

test("a platform that fails for all its Sources stops none of them", async () => {
    for (const failure of [
        refused,
        () => new SourceUnavailable("Gone", undefined, false, 404),
        () => new UnreadableAnswer(),
        () => new PrivateProfile(),
    ]) {
        const error = await pollFor(
            12,
            (link) => (link === rssLink ? undefined : failure()),
            [rssLink, ...channels],
        )
        for (const link of channels)
            assert.notEqual(await error(link), "source-unreachable")
    }
})

test("a Source that fails while its platform's others are read becomes unreachable", async () => {
    const error = await pollFor(
        12,
        (link) => (link === channels[0] ? refused() : undefined),
        channels,
    )
    assert.equal(await error(channels[0]), "source-unreachable")
    assert.equal(await error(channels[1]), undefined)
})

test("a platform's only Source, and all feeds of a closed site, become unreachable", async () => {
    const closed = ["https://closed.example/feed", "https://closed.example/two"]
    const error = await pollFor(
        12,
        (link) => (link === rssLink ? undefined : refused()),
        [rssLink, channels[0]!, ...closed],
    )
    for (const link of [channels[0]!, ...closed])
        assert.equal(await error(link), "source-unreachable")
})

test("a neighbour read before an outage of ours does not make its failures count", async () => {
    const start = Date.parse("2026-11-18T12:00:00Z")
    const hour = 3_600_000
    const [failing, quiet] = channels as [string, string]
    const store = await testStorage({
        sources: [
            new Source({
                rssLink: failing,
                lastFetchAt: new Date(start - hour),
                refreshState: { attemptAt: start - hour, automaticFailures: 6 },
            }),
            new Source({
                rssLink: quiet,
                lastFetchAt: new Date(start - hour),
                refreshState: { attemptAt: start - hour },
            }),
        ],
    })
    const deps = {
        ...featuresOff,
        ...store,
        feeds: {
            async fetch(): Promise<never> {
                throw new SourceUnavailable("Provider could not be reached")
            },
        },
    }
    for (let now = start; now < start + 11 * hour; now += 300_000)
        await refreshSource(failing, deps, "automatic", new Date(now)).catch(
            () => {},
        )
    const { refresh } = (await store.sources.findByLink(failing))!
    assert.ok((refresh.state.failures ?? 0) >= 8)
    assert.ok(refresh.state.automaticFailures! <= 7)
})
