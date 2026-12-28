import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { feedRoutes } from "../../api/feed.js"
import { PlatformOff, PlatformsOff } from "../../domain/sources/platformsOff.js"
import { Source } from "../../domain/sources/source.js"
import {
    OLDER_POSTS_RETRY_AFTER_MS,
    SourceHistory,
} from "../../domain/sources/sourceHistory.js"
import {
    mastodonAccountLink,
    telegramChannelLink,
} from "../../domain/sources/sourceLink.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { RssFeedFetcher } from "../../infrastructure/rss/rssFeedFetcher.js"
import { createRouteTestApp } from "../../test/support/createRouteTestApp.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import { post } from "../../test/storage/storageScenario.js"
import { crawlSources } from "./crawlSources.js"
import {
    loadOlderPostsPage,
    nextPageJob,
    olderPostsHook,
    reconcileOlderPosts,
    type OlderPostsDeps,
    type OlderPostsPageJob,
} from "./olderPosts.js"
import { refreshSource } from "./refreshSource.js"
import { storedSourceLinks } from "./storedSourceLinks.js"

const NOW = new Date("2026-12-28T12:00:00Z")
const HOUR = 60 * 60 * 1000
const later = (ms: number) => new Date(NOW.getTime() + ms)
const channel = telegramChannelLink("channel")
const site = "https://example.com/feed"
const off = PlatformsOff.from("telegram")

const nothing = async (): Promise<never> => assert.fail("nothing is asked")

/** Followed Sources, all long overdue. */
async function followed(links: string[], failures = 0) {
    return testStorage({
        users: [testUser("ada")],
        sources: links.map(
            (rssLink) =>
                new Source({
                    rssLink,
                    lastFetchAt: later(-48 * HOUR),
                    refreshState: {
                        dueAt: later(-24 * HOUR).getTime(),
                        ...(failures
                            ? { automaticFailures: failures, error: "403" }
                            : {}),
                    },
                }),
        ),
        subscriptions: links.map(
            (rssLink) => new Subscription({ userId: "ada", rssLink }),
        ),
    })
}

test("the crawl leaves a platform that is off alone, without holding up others (#129)", async () => {
    const channels = Array.from({ length: 60 }, (_, n) =>
        telegramChannelLink(`channel${n}`),
    )
    // One failure from being unreachable.
    const store = await followed([...channels, site], 13)
    const asked: string[] = []
    const deps = {
        ...featuresOff,
        ...store,
        feeds: {
            async fetch(link: string) {
                asked.push(link)
                return { fetchedAt: NOW, items: [] }
            },
        },
    }
    const crawl = (platformsOff: PlatformsOff, now: Date) =>
        crawlSources(
            { ...deps, platformsOff },
            { clock: () => now, siteRestMs: 1, onFeedError: assert.fail },
        )

    // Off for a month.
    for (let hour = 0; hour < 30 * 24; hour += 6)
        await crawl(off, later(hour * HOUR))
    assert.ok(asked.length > 0 && asked.every((link) => link === site))
    const { refresh } = (await store.sources.findByLink(channels[0]!))!
    assert.equal(refresh.unreachable, false)
    assert.equal(refresh.state.automaticFailures, 13)
    assert.deepEqual(
        (await store.platformHealth.countsSince(new Date(0))).map(
            ({ platform }) => platform,
        ),
        ["rss"],
    )

    // Switched on again: they come back over hours, not at once.
    asked.length = 0
    const on = 30 * 24 * HOUR - 6 * HOUR + 60_000
    await crawl(PlatformsOff.none, later(on))
    assert.ok(asked.length < 10, `${asked.length} in the first minute`)
    await crawl(PlatformsOff.none, later(on + 3 * HOUR))
    assert.equal(
        new Set(asked.filter((link) => link !== site)).size,
        channels.length,
    )
})

test("a Source that becomes due during the crawl is not asked either", async () => {
    const store = await followed([channel])
    const deps = {
        ...featuresOff,
        ...store,
        platformsOff: off,
        feeds: { fetch: nothing },
    }
    assert.deepEqual(await refreshSource(channel, deps, "automatic", NOW), [])
    await assert.rejects(
        refreshSource(channel, deps, "manual", NOW),
        PlatformOff,
    )
    const state = (await store.sources.findByLink(channel))!.refresh.state
    assert.deepEqual(state, { dueAt: later(-24 * HOUR).getTime() })
})

async function reader(t: TestContext) {
    const store = await followed([channel])
    await store.posts.saveAll([post("stored", channel)])
    const sourceLinks = new RssFeedFetcher(nothing, undefined, undefined, off)
    const app = await createRouteTestApp(
        t,
        feedRoutes(
            {
                ...featuresOff,
                ...store,
                platformsOff: off,
                now: () => NOW,
                sourceLinks,
                followedLinks: storedSourceLinks(store.sources, sourceLinks),
                feeds: { fetch: nothing },
                sourceHistories: store.sourceHistories,
            },
            async (token) => token,
        ),
    )
    const cookie = "session=ada"
    return {
        store,
        post: (url: string, rawRssLink: string) =>
            app.inject({
                method: "POST",
                url,
                headers: { cookie },
                payload: { userId: "ada", rawRssLink },
            }),
        get: (url: string, query: Record<string, string> = {}) =>
            app.inject({
                url,
                headers: { cookie },
                query: { userId: "ada", ...query },
            }),
    }
}

test("a reader cannot add or refresh its Sources, and is told why", async (t) => {
    const ada = await reader(t)
    for (const [url, link] of [
        ["/feed/preview", "https://t.me/another"],
        ["/feed/preview", channel],
        ["/feed", channel],
        ["/feed/refresh", channel],
    ] as const) {
        const response = await ada.post(url, link)
        assert.equal(response.statusCode, 422, url)
        assert.deepEqual(response.json(), { error: "platform-off" })
    }
})

test("stored Posts stay readable and the Subscription stays", async (t) => {
    const ada = await reader(t)
    await ada.store.sourceHistories.start(SourceHistory.start(channel, NOW))
    const list = await ada.get("/feed/posts", {
        list: "subscription",
        rssLink: channel,
    })
    assert.deepEqual(
        list.json().posts.map((item: { postId: string }) => item.postId),
        ["stored"],
    )
    const { feeds } = (await ada.get("/feed")).json()
    assert.equal(feeds.length, 1)
    // Not shown as loading for as long as the platform is off.
    assert.equal(feeds[0].olderPosts, undefined)
})

test("a link that only its server can tell is refused once it is known", async () => {
    const answers = (async (input) =>
        String(input).startsWith("https://social.example/")
            ? Response.json({
                  id: "7",
                  username: "ada",
                  url: "https://social.example/@ada",
              })
            : new Response("", { status: 404 })) as typeof fetch
    const link = "https://social.example/@ada"
    const reads = (platformsOff: PlatformsOff) =>
        new RssFeedFetcher(answers, undefined, undefined, platformsOff)
    assert.equal(
        await reads(PlatformsOff.none).resolve(link),
        mastodonAccountLink("https://social.example", "7"),
    )
    const mastodonOff = reads(PlatformsOff.from("mastodon"))
    await assert.rejects(mastodonOff.resolve(link), PlatformOff)
    assert.equal(await mastodonOff.resolve(site), site)
})

test("older Posts wait while the platform is off, and go on once it is on", async () => {
    const started = later(-3 * OLDER_POSTS_RETRY_AFTER_MS)
    const failing = telegramChannelLink("failing")
    const store = await testStorage({
        sources: [channel, failing, site].map(
            (rssLink) => new Source({ rssLink, lastFetchAt: NOW }),
        ),
        sourceHistories: [channel, site].map((link) =>
            SourceHistory.start(link, started),
        ),
    })
    await store.sourceHistories.start(
        SourceHistory.start(failing, started).fail("403", started),
    )
    const queued: OlderPostsPageJob[] = []
    const reads: string[] = []
    const deps: OlderPostsDeps = {
        ...featuresOff,
        ...store,
        histories: store.sourceHistories,
        platformsOff: off,
        readers: {
            readerFor: () => ({
                async readPage(link) {
                    reads.push(link)
                    return { items: [] }
                },
            }),
        },
        queue: {
            ...featuresOff.olderPostsQueue,
            async enqueuePage(job) {
                queued.push(job)
            },
            async hurryPage(job) {
                queued.push(job)
            },
        },
        now: () => NOW,
    }
    await reconcileOlderPosts(deps)
    assert.deepEqual(
        queued.map((job) => job.rssLink),
        [site],
    )
    const hook = olderPostsHook({ ...deps, subscriptions: store.subscriptions })
    assert.deepEqual(await hook.hurry([channel]), [])

    const history = (await store.sourceHistories.find(channel))!
    const page = nextPageJob(history)
    const held = await loadOlderPostsPage(page, deps)
    assert.equal(held.status, "held")
    assert.deepEqual(reads, [])
    assert.deepEqual(await store.sourceHistories.find(channel), history)

    const on = { ...deps, platformsOff: PlatformsOff.none }
    queued.length = 0
    await reconcileOlderPosts(on)
    assert.equal(queued.length, 3)
    assert.equal((await loadOlderPostsPage(page, on)).status, "stored")
})
