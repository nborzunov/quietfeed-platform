import { siteOf } from "../../domain/sources/site.js"
import { faultOf } from "../../domain/sources/refreshPolicy.js"
import assert from "node:assert/strict"
import { test } from "node:test"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { youtubeFeedLink } from "../../domain/sources/sourceLink.js"
import {
    OLDER_POSTS_RETRY_AFTER_MS,
    SourceHistory,
} from "../../domain/sources/sourceHistory.js"
import { User } from "../../domain/users/user.js"
import { deliveryWorld, USER_ID } from "../../test/support/deliveryFixtures.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import { pageQueue } from "../../test/support/olderPostsLoad.js"
import {
    testQueues,
    until,
    withOutages,
} from "../../test/support/testQueues.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsReader,
    type OlderPostsReaders,
} from "../feeds/olderPostsReader.js"
import {
    bullmqImageArchiveQueue,
    imageArchiveRequests,
    type ArchiveJobData,
} from "../../infrastructure/images/imageJobs.js"
import {
    announceNotifications,
    recordSourceNotifications,
} from "../notifications/createNotification.js"
import { newPostsHook } from "../notifications/newPostNotifications.js"
import { getTimeline } from "../timeline/getTimeline.js"
import { subscribeToSource } from "../subscriptions/subscribeToSource.js"
import { unsubscribeFromSource } from "../subscriptions/unsubscribeFromSource.js"
import {
    failOlderPosts,
    loadOlderPostsPage,
    olderPostsHook,
    reconcileOlderPosts,
    type OlderPostsDeps,
    type OlderPostsPageJob,
} from "./olderPosts.js"
import { refreshSource } from "./refreshSource.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { replacing } from "../../test/support/testStorage.js"

const CHANNEL = "https://www.youtube.com/feeds/videos.xml?channel_id=UC1"
const OTHER_SOURCE = "https://example.com/other.xml"
const SECOND_USER = "grace"

/** `count` videos, newest first, all published before the world's clock. */
function videos(count: number, before: Date, from = 0): Post[] {
    return Array.from(
        { length: count },
        (_, index) =>
            new Post({
                id: `v${String(from + index).padStart(4, "0")}`,
                rssLink: CHANNEL,
                title: `Title ${from + index}`,
                link: `https://www.youtube.com/watch?v=v${from + index}`,
                publishedAt: new Date(
                    before.getTime() - (from + index + 1) * 3_600_000,
                ),
                content: "",
                contentSnippet: "",
                summary: "",
                imageUrl: `https://i.ytimg.com/vi/v${from + index}/mqdefault.jpg`,
            }),
    )
}

/** A platform's history, paged by offset; it can fail or hang on demand. */
type FakeReader = OlderPostsReader & {
    history: Post[]
    cursors: (string | undefined)[]
    failures: number
    hang: Promise<void> | undefined
}

function fakeReader(history: Post[], pageSize = 50): FakeReader {
    const reader: FakeReader = {
        history,
        cursors: [],
        failures: 0,
        hang: undefined,
        async readPage(_rssLink, cursor) {
            reader.cursors.push(cursor)
            if (reader.hang) await reader.hang
            if (reader.failures > 0) {
                reader.failures--
                throw new Error("quotaExceeded")
            }
            const start = cursor ? Number(cursor) : 0
            const end = start + pageSize
            return {
                items: fetchedItems(reader.history.slice(start, end)),
                ...(end < reader.history.length ? { next: String(end) } : {}),
            }
        },
    }
    return reader
}

/** Queued pages without their load, which every test world starts once. */
function pagesOf(jobs: OlderPostsPageJob[]) {
    return jobs.map(({ rssLink, page }) => ({ rssLink, page }))
}

async function world(options: { history?: Post[]; reader?: boolean } = {}) {
    const base = await deliveryWorld()
    const { repositories } = base
    const startedAt = base.now()
    const reader = fakeReader(options.history ?? videos(120, startedAt))
    const readers: OlderPostsReaders = {
        readerFor: (rssLink) =>
            rssLink === CHANNEL && options.reader !== false
                ? reader
                : undefined,
    }
    const queues = await testQueues()
    const { queue, redis } = withOutages(pageQueue(queues).queue)
    const { waitingPages, runPages } = pageQueue(queues)
    const images = imageArchiveRequests(
        {
            imageAssets: repositories.imageAssets,
            queue: bullmqImageArchiveQueue(queues.jobs),
            now: base.now,
        },
        base.log,
    )
    const deps: OlderPostsDeps = {
        histories: repositories.sourceHistories,
        sources: repositories.sources,
        siteWaits: repositories.siteWaits,
        platformsOff: featuresOff.platformsOff,
        videoLengths: featuresOff.videoLengths,
        posts: repositories.posts,
        readers,
        queue,
        transaction: repositories.transaction,
        images,
        events: base.events,
        log: base.log,
        now: base.now,
    }
    const hook = olderPostsHook({
        ...deps,
        subscriptions: repositories.subscriptions,
    })
    let polled: Post[] = []
    const feeds: FeedFetcher = {
        fetch: async () => ({
            title: "Channel",
            kind: "video",
            fetchedAt: base.now(),
            items: fetchedItems(polled),
        }),
    }
    const notify = {
        recordSourceNotifications: (
            input: Parameters<typeof recordSourceNotifications>[1],
        ) => recordSourceNotifications(base.notificationDeps, input),
        announceNotifications: (
            record: Parameters<typeof announceNotifications>[1],
        ) => announceNotifications(base.notificationDeps, record),
    }
    const refreshDeps = {
        ...featuresOff,
        ...repositories,
        feeds,
        images,
        newPosts: newPostsHook({
            notify,
            userPosts: repositories.userPosts,
            events: base.events,
            log: base.log,
        }),
    }
    let polls = 0
    const warnings: { message: string; details: object }[] = []
    deps.log = {
        info: base.log.info,
        warn: (details, message) => warnings.push({ message, details }),
    }
    return {
        ...base,
        /** What the load logged at warning level. */
        warnings: () => warnings,
        repositories,
        reader,
        queue,
        redis,
        queues,
        waitingPages,
        deps,
        startedAt,
        async setUp() {
            await repositories.users.save(
                new User({
                    id: SECOND_USER,
                    email: "grace@example.com",
                    createdAt: startedAt,
                }),
            )
            for (const rssLink of [CHANNEL, OTHER_SOURCE])
                await repositories.sources.save(
                    new Source({
                        rssLink,
                        title: rssLink,
                        lastFetchAt: startedAt,
                    }),
                )
        },
        subscribe(userId: string, rssLink = CHANNEL) {
            return subscribeToSource(
                { rawRssLink: rssLink, userId },
                {
                    ...repositories,
                    sourceLinks: { resolve: async (link: string) => link },
                    olderPosts: hook,
                    now: deps.now,
                },
            )
        },
        /** What the free feed shows; the next poll stores it. */
        feed(posts: Post[]) {
            polled = posts
        },
        async poll(rssLink = CHANNEL) {
            polls++
            await refreshSource(
                rssLink,
                refreshDeps,
                "manual",
                new Date(startedAt.getTime() + polls * 600_000),
            )
        },
        /** Runs the queued pages, retries included, until none is left; returns every attempt. */
        drain: () => runPages(deps),
        /** Runs only the next `runs` attempts. */
        runPages: (runs: number) => runPages(deps, runs),
        /** The images queued for the archive, all at low priority. */
        async lowImages() {
            const jobs = await queues.waiting<ArchiveJobData>("images")
            for (const job of jobs)
                assert.equal(await job.getState(), "prioritized")
            return jobs.map((job) => job.data)
        },
        async notifications(userId: string) {
            return (
                await repositories.notifications.listByUser(userId, {
                    limit: 100,
                })
            ).items
        },
        eventsNamed<N extends keyof EventPayloads>(name: N) {
            return base.events.published
                .filter((event) => event.name === name)
                .map((event) => event.payload as EventPayloads[N])
        },
    }
}

test("a Source's first Subscription loads its older Posts page by page until the oldest", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)

    assert.deepEqual(pagesOf(await w.waitingPages()), [
        { rssLink: CHANNEL, page: 0 },
    ])
    assert.deepEqual(w.eventsNamed("source.olderPosts"), [
        { rssLink: CHANNEL, state: "loading", loaded: 0 },
    ])
    await w.drain()

    assert.deepEqual(w.reader.cursors, [undefined, "50", "100"])
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "complete")
    assert.equal(history?.pages, 3)
    assert.equal(history?.loaded, 120)
    assert.equal((await w.repositories.posts.listByLink(CHANNEL)).length, 120)
    assert.deepEqual(w.eventsNamed("source.olderPosts").at(-1), {
        rssLink: CHANNEL,
        state: "complete",
        loaded: 120,
    })
})

test("loaded Posts are read, write no per-user rows, notify no one and are never discovered", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.repositories.subscriptions.saveNotify(USER_ID, CHANNEL, {
        notify: true,
    })
    await w.drain()

    assert.deepEqual(
        await w.repositories.userPosts.listByUserAndLink(USER_ID, CHANNEL),
        [],
    )
    const counts = await w.repositories.userPosts.countUnreadByLinks(USER_ID, [
        CHANNEL,
    ])
    assert.equal(counts.get(CHANNEL) ?? 0, 0)
    const first = await w.repositories.userPosts.find(USER_ID, "v0000")
    assert.equal(first?.readState, "read")
    assert.deepEqual(await w.notifications(USER_ID), [])
    assert.deepEqual(w.eventsNamed("posts.discovered"), [])
    // Not new, so no Digest lists them.
    for (const post of await w.repositories.posts.listByLink(CHANNEL))
        assert.equal(post.discoveredAt, undefined)
    const timeline = (
        await getTimeline(
            { userId: USER_ID },
            {
                ...featuresOff,
                ...w.repositories,
                sourceHistories: w.repositories.sourceHistories,
            },
        )
    ).find((item) => item.rssLink === CHANNEL)
    assert.equal(timeline?.postCount, 120)
    assert.equal(timeline?.unreadCount, 0)
    assert.equal(timeline?.olderPosts, "complete")
})

test("a second subscriber, or a resubscription, never starts another load", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.drain()
    const readsAfterFirst = w.reader.cursors.length
    const eventsAfterFirst = w.eventsNamed("source.olderPosts").length

    await w.subscribe(SECOND_USER)
    await unsubscribeFromSource(
        { userId: USER_ID, rawRssLink: CHANNEL },
        { ...w.repositories, sourceLinks: { resolve: async (link) => link } },
    )
    await w.subscribe(USER_ID)

    assert.deepEqual(await w.waitingPages(), [])
    assert.equal(w.reader.cursors.length, readsAfterFirst)
    assert.equal(w.eventsNamed("source.olderPosts").length, eventsAfterFirst)
})

test("a Source whose platform has no reader (no API key) loads nothing older", async () => {
    const w = await world({ reader: false })
    await w.setUp()
    await w.subscribe(USER_ID)

    assert.equal(await w.repositories.sourceHistories.find(CHANNEL), null)
    assert.deepEqual(await w.waitingPages(), [])
})

test("the preview before subscribing stays latest-only", async () => {
    const w = await world()
    await w.setUp()
    w.feed(videos(15, w.startedAt))
    await refreshSource(
        CHANNEL,
        {
            ...featuresOff,
            ...w.repositories,
            feeds: {
                fetch: async () => ({
                    title: "Channel",
                    fetchedAt: w.now(),
                    items: fetchedItems(videos(15, w.startedAt)),
                }),
            },
        },
        "preview",
    )

    assert.equal(await w.repositories.sourceHistories.find(CHANNEL), null)
    assert.equal((await w.repositories.posts.listByLink(CHANNEL)).length, 15)
})

test("a load over more than 20 pages (more than 1,000 Posts) loads the whole history: complete, every Post stored and read, no per-user rows, no Notifications", async () => {
    const w = await world()
    w.reader.history = videos(1_250, w.startedAt)
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.repositories.subscriptions.saveNotify(USER_ID, CHANNEL, {
        notify: true,
    })
    await w.drain()

    assert.equal(w.reader.cursors.length, 25)
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "complete")
    assert.equal(history?.pages, 25)
    assert.equal(history?.loaded, 1_250)
    const stored = await w.repositories.posts.listByLink(CHANNEL)
    assert.equal(stored.length, 1_250)
    assert.equal(new Set(stored.map((post) => post.id)).size, 1_250)
    assert.deepEqual(
        await w.repositories.userPosts.listByUserAndLink(USER_ID, CHANNEL),
        [],
    )
    const counts = await w.repositories.userPosts.countUnreadByLinks(USER_ID, [
        CHANNEL,
    ])
    assert.equal(counts.get(CHANNEL) ?? 0, 0)
    const oldest = await w.repositories.userPosts.find(USER_ID, "v1249")
    assert.equal(oldest?.readState, "read")
    assert.deepEqual(await w.notifications(USER_ID), [])
    assert.deepEqual(w.eventsNamed("posts.discovered"), [])
    assert.deepEqual(w.eventsNamed("source.olderPosts").at(-1), {
        rssLink: CHANNEL,
        state: "complete",
        loaded: 1_250,
    })
})

test("a quota error in the middle of a long load keeps what was stored, and the next day's retry continues from the stored cursor", async () => {
    const w = await world()
    w.reader.history = videos(1_250, w.startedAt)
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.runPages(12)
    // YouTube answers quotaExceeded on every attempt of page 13.
    w.reader.failures = 3
    await w.drain()

    const failed = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(failed?.state, "failed")
    assert.equal(failed?.cursor, "600")
    assert.equal(failed?.loaded, 600)
    assert.match(failed?.error ?? "", /quotaExceeded/)
    assert.equal((await w.repositories.posts.listByLink(CHANNEL)).length, 600)

    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    assert.equal(await reconcileOlderPosts(w.deps), 1)
    const readsBeforeRetry = w.reader.cursors.length
    await w.drain()

    assert.equal(w.reader.cursors[readsBeforeRetry], "600")
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "complete")
    assert.equal(history?.loaded, 1_250)
    assert.equal(history?.error, undefined)
    const stored = await w.repositories.posts.listByLink(CHANNEL)
    assert.equal(stored.length, 1_250)
    assert.equal(new Set(stored.map((post) => post.id)).size, 1_250)
})

test("a Post polling already stored is not stored twice and keeps its reader state", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    // Polling finds the latest 15 before the first page runs; the second is new.
    w.feed(videos(15, w.startedAt))
    await w.poll()
    const polled = await w.repositories.posts.listByIds(["v0001"])
    await w.drain()

    const stored = await w.repositories.posts.listByLink(CHANNEL)
    assert.equal(stored.length, 120)
    assert.equal(new Set(stored.map((post) => post.id)).size, 120)
    const [kept] = await w.repositories.posts.listByIds(["v0001"])
    assert.deepEqual(kept?.discoveredAt, polled[0]?.discoveredAt)
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.loaded,
        120,
    )
})

test("a video published after the load started is left to polling, which notifies it", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.repositories.subscriptions.saveNotify(USER_ID, CHANNEL, {
        notify: true,
    })
    w.advance(60_000)
    const fresh = new Post({
        id: "fresh",
        rssLink: CHANNEL,
        title: "Fresh",
        link: "https://www.youtube.com/watch?v=fresh",
        publishedAt: w.now(),
        content: "",
        contentSnippet: "",
        summary: "",
    })
    w.reader.history = [fresh, ...videos(120, w.startedAt)]
    await w.drain()
    assert.equal((await w.repositories.posts.listByIds(["fresh"])).length, 0)

    w.feed([fresh])
    await w.poll()
    assert.equal(
        (await w.repositories.userPosts.find(USER_ID, "fresh"))?.readState,
        "unread",
    )
    assert.equal((await w.notifications(USER_ID)).length, 1)
})

test("a restart resumes from the stored cursor, and a page that ran twice is stored once", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    // Page 0 commits, but queuing page 1 fails (Redis down): the job fails.
    w.redis.down = true
    const [first] = await w.runPages(1)
    assert.match(String(first?.error), /Redis is down/)
    w.redis.down = false
    assert.equal((await w.repositories.sourceHistories.find(CHANNEL))?.pages, 1)

    // Its retry stores nothing and queues page 1 from the stored cursor.
    const [again] = await w.runPages(1)
    assert.deepEqual(again?.data, first?.data)
    assert.deepEqual(again?.result, { status: "skipped" })
    assert.deepEqual(pagesOf(await w.waitingPages()), [
        { rssLink: CHANNEL, page: 1 },
    ])
    await w.drain()

    assert.deepEqual(w.reader.cursors, [undefined, "50", "100"])
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.loaded,
        120,
    )
})

test("the reconciler queues loads whose next page was lost, and only those", async () => {
    const w = await world()
    await w.setUp()
    w.redis.down = true
    await w.subscribe(USER_ID)
    w.redis.down = false
    assert.deepEqual(await w.waitingPages(), [])
    assert.ok(
        w.logs.some(
            (entry) =>
                entry.message ===
                "could not queue the first page of older Posts",
        ),
    )

    assert.equal(await reconcileOlderPosts(w.deps), 1)
    assert.equal(await reconcileOlderPosts(w.deps), 1)
    assert.deepEqual(pagesOf(await w.waitingPages()), [
        { rssLink: CHANNEL, page: 0 },
    ])
    await w.drain()
    assert.equal(await reconcileOlderPosts(w.deps), 0)
})

test("provider errors are retried; a page that keeps failing ends the load as failed and keeps what loaded", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.drain()
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "complete",
    )

    const v = await world()
    await v.setUp()
    await v.subscribe(USER_ID)
    v.reader.failures = 2
    await v.drain()
    assert.equal(
        (await v.repositories.sourceHistories.find(CHANNEL))?.state,
        "complete",
    )

    const u = await world()
    await u.setUp()
    await u.subscribe(USER_ID)
    await u.runPages(1)
    u.reader.failures = 3
    await u.drain()
    const failed = await u.repositories.sourceHistories.find(CHANNEL)
    assert.equal(failed?.state, "failed")
    assert.equal(failed?.loaded, 50)
    assert.equal((await u.repositories.posts.listByLink(CHANNEL)).length, 50)
    assert.deepEqual(u.eventsNamed("source.olderPosts").at(-1), {
        rssLink: CHANNEL,
        state: "failed",
        loaded: 50,
    })
})

test("images of loaded Posts are archived at low priority, only after loading ends", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.runPages(1)
    assert.deepEqual(await w.lowImages(), [])

    await w.drain()
    const images = (await w.lowImages()).map((image) => image.originUrl)
    assert.equal(images.length, 120)
    assert.ok(images.includes("https://i.ytimg.com/vi/v0/mqdefault.jpg"))
})

test("loaded Posts' thumbnails are archived as artwork only (#80)", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.drain()
    const images = await w.lowImages()
    assert.equal(images.length, 120)
    assert.deepEqual(
        new Set(images.map((image) => String(image.uses))),
        new Set(["artwork"]),
    )
})

test("an older Post's image that is also in its text is archived for both uses (#80)", async () => {
    const history = videos(3, new Date("2026-11-01T00:00:00Z")).map(
        (post, index) =>
            index === 0
                ? new Post({
                      ...post,
                      content: `<p>Intro</p><img src="${post.imageUrl}">`,
                  })
                : post,
    )
    const w = await world({ history })
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.drain()
    const uses = new Map(
        (await w.lowImages()).map((image) => [image.originUrl, image.uses]),
    )
    assert.deepEqual(uses.get("https://i.ytimg.com/vi/v0/mqdefault.jpg"), [
        "artwork",
        "inline",
    ])
    assert.deepEqual(uses.get("https://i.ytimg.com/vi/v1/mqdefault.jpg"), [
        "artwork",
    ])
})

test("a page that waits on its provider does not hold up polling of other Sources", async (t) => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.subscribe(USER_ID, OTHER_SOURCE)
    let release!: () => void
    w.reader.hang = new Promise<void>((resolve) => {
        release = resolve
    })
    // A failed check must not leave the page, and so the run, waiting.
    t.after(() => release())
    const page = w.runPages(1)
    await until(() => w.reader.cursors.length === 1)

    w.feed([])
    await w.poll(OTHER_SOURCE)
    const other = await w.repositories.sources.findByLink(OTHER_SOURCE)
    assert.notEqual(other?.refresh.state.completedAt, undefined)

    release()
    const [run] = await page
    assert.equal((run?.result as { status: string }).status, "stored")
})

test("a stored cursor the reader cannot read fails the load at once", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.runPages(1)
    w.reader.readPage = async () => {
        throw new InvalidOlderPostsCursor()
    }

    const [run] = await w.drain()

    assert.deepEqual(run?.result, { status: "skipped" })
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "failed")
    assert.equal(history?.loaded, 50)
    assert.equal(history?.cursor, "50")
})

test("the reconciler ends as failed a load whose page job died without recording it", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.runPages(1)
    // Page 1 stalled too often and BullMQ failed it; the load still says loading.
    await w.queues.giveUp("history.page")
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "loading",
    )

    assert.equal(await reconcileOlderPosts(w.deps), 0)

    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "failed")
    assert.equal(history?.loaded, 50)
    assert.deepEqual(await w.waitingPages(), [])
})

test("a page job from an earlier load of the Source neither stores nor fails the current load", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    const current = (await w.waitingPages())[0]!
    // The Source was erased and subscribed again: a job of the earlier load
    // for the same page is still queued.
    const earlier = { ...current, load: current.load - 60_000 }

    assert.deepEqual(await loadOlderPostsPage(earlier, w.deps), {
        status: "skipped",
    })
    await failOlderPosts(earlier, "quotaExceeded", w.deps)

    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "loading")
    assert.equal(history?.pages, 0)
    const [run] = await w.runPages(1)
    assert.deepEqual(run?.data, current)
    assert.equal((run?.result as { status: string }).status, "stored")
})

test("one load the reconciler cannot handle does not hold up the others", async () => {
    const w = await world()
    await w.setUp()
    w.redis.down = true
    await w.subscribe(USER_ID)
    w.redis.down = false
    const loading = await w.repositories.sourceHistories.find(CHANNEL)
    await w.repositories.sourceHistories.start(
        SourceHistory.start(OTHER_SOURCE, loading!.startedAt),
    )

    const warnings: string[] = []
    const log = {
        ...w.deps.log,
        warn: (_data: unknown, message: string) => void warnings.push(message),
    }

    // Redis fails the first load's check only.
    w.redis.blips = 1
    assert.equal(await reconcileOlderPosts({ ...w.deps, log }), 1)
    assert.equal((await w.waitingPages()).length, 1)
    assert.equal(warnings.length, 1)
})

test("a reconcile where every load fails throws, so the outage shows", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    const loading = await w.repositories.sourceHistories.find(CHANNEL)
    await w.repositories.sourceHistories.start(
        SourceHistory.start(OTHER_SOURCE, loading!.startedAt),
    )
    w.redis.down = true
    const log = { ...w.deps.log, warn() {} }

    await assert.rejects(
        reconcileOlderPosts({ ...w.deps, log }),
        /Redis is down/,
    )
})

test("a reader at the end of a list moves each loading Source's next page ahead of other waiting pages", async () => {
    const w = await world()
    await w.setUp()
    await w.repositories.sourceHistories.start(
        SourceHistory.start(OTHER_SOURCE, w.startedAt),
    )
    await w.deps.queue.enqueuePage({
        rssLink: OTHER_SOURCE,
        load: w.startedAt.getTime(),
        page: 0,
    })
    await w.subscribe(USER_ID)
    assert.deepEqual(pagesOf(await w.waitingPages()), [
        { rssLink: OTHER_SOURCE, page: 0 },
        { rssLink: CHANNEL, page: 0 },
    ])

    const hook = olderPostsHook({
        ...w.deps,
        subscriptions: w.repositories.subscriptions,
    })
    assert.deepEqual(await hook.hurry([CHANNEL]), [CHANNEL])

    assert.deepEqual(pagesOf(await w.waitingPages()), [
        { rssLink: CHANNEL, page: 0 },
        { rssLink: OTHER_SOURCE, page: 0 },
    ])
    // The page after the hurried one waits its turn again.
    await w.runPages(1)
    assert.deepEqual(pagesOf(await w.waitingPages()), [
        { rssLink: OTHER_SOURCE, page: 0 },
        { rssLink: CHANNEL, page: 1 },
    ])
})

test("Sources that finished, or never loaded older Posts, are not hurried", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.drain()
    const hook = olderPostsHook({
        ...w.deps,
        subscriptions: w.repositories.subscriptions,
    })

    assert.deepEqual(await hook.hurry([CHANNEL, OTHER_SOURCE]), [])
    assert.deepEqual(await w.waitingPages(), [])
})

test("a reader hurrying a page that is running, or done, does not run it again", async (t) => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    const hook = olderPostsHook({
        ...w.deps,
        subscriptions: w.repositories.subscriptions,
    })
    const first = (await w.waitingPages())[0]!
    let release!: () => void
    w.reader.hang = new Promise<void>((resolve) => {
        release = resolve
    })
    // A failed check must not leave the page, and so the run, waiting.
    t.after(() => release())
    const running = w.drain()
    await until(() => w.reader.cursors.length === 1)
    assert.deepEqual(await hook.hurry([CHANNEL]), [CHANNEL])
    assert.deepEqual(await w.waitingPages(), [])
    release()
    const pages = (runs: { data: unknown }[]) =>
        runs.map((run) => (run.data as OlderPostsPageJob).page)
    assert.deepEqual(pages(await running), [0, 1, 2])

    await w.queue.hurryPage(first)
    assert.deepEqual(await w.drain(), [])
})

test("every stored page tells subscribers, so a list at its end continues", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.drain()

    assert.deepEqual(w.eventsNamed("source.olderPosts"), [
        { rssLink: CHANNEL, state: "loading", loaded: 0 },
        { rssLink: CHANNEL, state: "loading", loaded: 50 },
        { rssLink: CHANNEL, state: "loading", loaded: 100 },
        { rssLink: CHANNEL, state: "complete", loaded: 120 },
    ])
})

test("a page the queue cannot move ahead still loads in the background; the error is logged", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    w.redis.down = true
    const warnings: string[] = []
    const hook = olderPostsHook({
        ...w.deps,
        log: {
            ...w.deps.log,
            warn: (_data: unknown, message: string) =>
                void warnings.push(message),
        },
        subscriptions: w.repositories.subscriptions,
    })

    assert.deepEqual(await hook.hurry([CHANNEL]), [CHANNEL])
    assert.deepEqual(warnings, ["could not move a page of older Posts ahead"])
    w.redis.down = false
    await w.drain()
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "complete",
    )
})

/** A world whose load stored page 0, then failed on page 1 (the cursor "50"). */
async function failedWorld() {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.runPages(1)
    w.reader.failures = 3
    await w.drain()
    const failed = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(failed?.state, "failed")
    w.reader.cursors.length = 0
    return { ...w, failed: failed! }
}

test("a failed load is retried the next day from its stored cursor, and is failed until that works", async () => {
    const w = await failedWorld()

    // The same day nothing is retried.
    w.advance(OLDER_POSTS_RETRY_AFTER_MS - 1)
    assert.equal(await reconcileOlderPosts(w.deps), 0)
    assert.deepEqual(await w.waitingPages(), [])

    w.advance(1)
    assert.equal(await reconcileOlderPosts(w.deps), 1)
    // A reconcile while the retry waits queues nothing more.
    assert.equal(await reconcileOlderPosts(w.deps), 1)
    assert.deepEqual(await w.waitingPages(), [
        {
            rssLink: CHANNEL,
            load: w.failed.load,
            page: 1,
            retryOf: w.failed.failedAt,
        },
    ])
    // Until a page of the retry stores, the Source still shows its note.
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "failed",
    )

    await w.drain()
    assert.deepEqual(w.reader.cursors, ["50", "100"])
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "complete")
    assert.equal(history?.loaded, 120)
    assert.equal(history?.error, undefined)
    assert.equal((await w.repositories.posts.listByLink(CHANNEL)).length, 120)
    assert.deepEqual(w.eventsNamed("source.olderPosts").slice(-2), [
        { rssLink: CHANNEL, state: "loading", loaded: 100 },
        { rssLink: CHANNEL, state: "complete", loaded: 120 },
    ])
    assert.equal(await reconcileOlderPosts(w.deps), 0)
})

test("a retry that keeps failing stays failed and tries again a day later", async () => {
    const w = await failedWorld()
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(w.deps)
    w.reader.failures = 3
    await w.drain()

    const refailed = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(refailed?.state, "failed")
    assert.equal(refailed?.loaded, 50)
    assert.equal(refailed?.cursor, "50")
    assert.deepEqual(w.reader.cursors, ["50", "50", "50"])
    assert.equal(refailed?.failedAt, w.now().getTime())
    assert.deepEqual(w.eventsNamed("source.olderPosts").at(-1), {
        rssLink: CHANNEL,
        state: "failed",
        loaded: 50,
    })

    w.advance(OLDER_POSTS_RETRY_AFTER_MS - 1)
    assert.equal(await reconcileOlderPosts(w.deps), 0)
    w.advance(1)
    assert.equal(await reconcileOlderPosts(w.deps), 1)
    await w.drain()
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "complete",
    )
})

test("a retry whose job died without recording it fails again and waits another day", async () => {
    const w = await failedWorld()
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(w.deps)
    await w.queues.giveUp("history.page")

    assert.equal(await reconcileOlderPosts(w.deps), 0)

    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "failed")
    assert.equal(history?.failedAt, w.now().getTime())
    assert.deepEqual(await w.waitingPages(), [])
})

test("the page job that failed, or an old retry, never stores into a failed load", async () => {
    const w = await failedWorld()
    const failedPage = { rssLink: CHANNEL, load: w.failed.load, page: 1 }
    assert.deepEqual(await loadOlderPostsPage(failedPage, w.deps), {
        status: "skipped",
    })
    const oldRetry = { ...failedPage, retryOf: w.failed.failedAt! - 1 }
    assert.deepEqual(await loadOlderPostsPage(oldRetry, w.deps), {
        status: "skipped",
    })
    await failOlderPosts(oldRetry, "late", w.deps)

    assert.deepEqual(w.reader.cursors, [])
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.failedAt, w.failed.failedAt)
    assert.equal(history?.error, w.failed.error)
})

test("a load that fails never backs off or marks the Source's polling", async () => {
    const w = await failedWorld()
    await w.repositories.subscriptions.saveNotify(USER_ID, CHANNEL, {
        notify: true,
    })
    const source = await w.repositories.sources.findByLink(CHANNEL)
    assert.equal(source?.refresh.state.error, undefined)
    assert.equal(source?.refresh.state.retryAt, undefined)
    assert.equal(source?.refresh.state.failures ?? 0, 0)

    w.advance(60_000)
    const fresh = new Post({
        id: "fresh",
        rssLink: CHANNEL,
        title: "Fresh",
        link: "https://www.youtube.com/watch?v=fresh",
        publishedAt: w.now(),
        content: "",
        contentSnippet: "",
        summary: "",
    })
    w.feed([fresh])
    await w.poll()

    const polled = await w.repositories.sources.findByLink(CHANNEL)
    assert.equal(polled?.refresh.state.error, undefined)
    assert.equal(polled?.refresh.state.retryAt, undefined)
    assert.equal(polled?.refresh.state.failures ?? 0, 0)
    assert.equal(
        (await w.repositories.userPosts.find(USER_ID, "fresh"))?.readState,
        "unread",
    )
    assert.equal((await w.notifications(USER_ID)).length, 1)
    const timeline = (
        await getTimeline(
            { userId: USER_ID },
            {
                ...featuresOff,
                ...w.repositories,
                sourceHistories: w.repositories.sourceHistories,
            },
        )
    ).find((item) => item.rssLink === CHANNEL)
    assert.equal(timeline?.olderPosts, "failed")
    assert.equal(timeline?.refresh?.error, undefined)
    assert.equal(timeline?.refresh?.retryAt, undefined)
})

test("a retry that fails again announces nothing and archives no images again", async () => {
    const w = await failedWorld()
    const events = w.eventsNamed("source.olderPosts").length
    const images = (await w.lowImages()).length
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(w.deps)
    w.reader.failures = 3
    await w.drain()

    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "failed",
    )
    assert.equal(w.eventsNamed("source.olderPosts").length, events)
    assert.equal((await w.lowImages()).length, images)
})

test("a stored cursor still unreadable on its retry makes the next retry start from the newest page", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.runPages(1)
    const readPage = w.reader.readPage
    w.reader.readPage = async () => {
        throw new InvalidOlderPostsCursor()
    }
    await w.runPages(1)
    // The first failure keeps the cursor: the retry tries it once more.
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.cursor,
        "50",
    )
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(w.deps)
    await w.drain()
    const restarted = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(restarted?.state, "failed")
    assert.equal(restarted?.cursor, undefined)
    assert.equal(restarted?.loaded, 0)
    // Posts already loaded stay.
    assert.equal((await w.repositories.posts.listByLink(CHANNEL)).length, 50)

    w.reader.readPage = readPage
    w.reader.cursors.length = 0
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    assert.equal(await reconcileOlderPosts(w.deps), 1)
    await w.drain()

    assert.deepEqual(w.reader.cursors, [undefined, "50", "100"])
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "complete")
    assert.equal(history?.loaded, 120)
    assert.equal((await w.repositories.posts.listByLink(CHANNEL)).length, 120)
})

/** Takes the next waiting page off the queue, leaving it empty: its job is lost. */
async function takePage(w: Awaited<ReturnType<typeof world>>) {
    const [page] = await w.waitingPages()
    await w.queues.jobs.queue("history").drain()
    return page
}

/** A load whose daily retries all failed, until it stopped. */
async function unreachableWorld() {
    const w = await failedWorld()
    const states: (string | undefined)[] = []
    for (let day = 0; day < 3; day += 1) {
        w.advance(OLDER_POSTS_RETRY_AFTER_MS)
        // Another Source answers, so the failures are not ours.
        await w.repositories.sources.save(
            new Source({ rssLink: OTHER_SOURCE, lastFetchAt: w.now() }),
        )
        await reconcileOlderPosts(w.deps)
        w.reader.failures = 3
        await w.drain()
        states.push((await w.repositories.sourceHistories.find(CHANNEL))?.state)
    }
    assert.deepEqual(states, ["failed", "failed", "unreachable"])
    w.reader.cursors.length = 0
    const hook = olderPostsHook({
        ...w.deps,
        subscriptions: w.repositories.subscriptions,
    })
    return { ...w, hook }
}

test("a load whose three daily retries fail stops, keeps what it stored and tells subscribers", async () => {
    const w = await unreachableWorld()
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.cursor, "50")
    assert.equal((await w.repositories.posts.listByLink(CHANNEL)).length, 50)
    assert.deepEqual(w.eventsNamed("source.olderPosts").at(-1), {
        rssLink: CHANNEL,
        state: "unreachable",
        loaded: 50,
    })
    w.advance(30 * OLDER_POSTS_RETRY_AFTER_MS)
    assert.equal(await reconcileOlderPosts(w.deps), 0)
    assert.deepEqual(await w.waitingPages(), [])
})

test("a reader's refresh continues a stopped load from where it stopped", async () => {
    const w = await unreachableWorld()
    await w.hook.retry(CHANNEL)
    await w.drain()
    assert.deepEqual(w.reader.cursors, ["50", "100"])
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "complete",
    )
    assert.equal((await w.repositories.posts.listByLink(CHANNEL)).length, 120)
})

test("a stopped load that fails for the reader too stops again at once", async () => {
    const w = await unreachableWorld()
    for (let time = 0; time < 2; time += 1) {
        w.advance(60_000)
        await w.hook.retry(CHANNEL)
        w.reader.failures = 2
        await w.drain()
        assert.equal(
            (await w.repositories.sourceHistories.find(CHANNEL))?.state,
            "unreachable",
        )
    }
    // Two tries each: the reader is waiting.
    assert.equal(w.reader.cursors.length, 4)
})

test("a refresh leaves a load alone that has not stopped", async () => {
    const w = await failedWorld()
    const hook = olderPostsHook({
        ...w.deps,
        subscriptions: w.repositories.subscriptions,
    })
    await hook.retry(CHANNEL)
    await hook.retry("https://example.com/never-loaded")
    assert.deepEqual(await w.waitingPages(), [])
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.failedAt, w.failed.failedAt)
})

test("while a reader's refresh retries a stopped load, it shows as loading, and a lost job is queued again", async () => {
    const w = await unreachableWorld()
    w.advance(60_000)
    await w.hook.retry(CHANNEL)
    const states = await w.repositories.sourceHistories.statesByLinks([CHANNEL])
    assert.equal(states.get(CHANNEL), "loading")
    assert.equal(w.eventsNamed("source.olderPosts").at(-1)?.state, "loading")

    const job = await takePage(w)
    assert.ok(job)
    await reconcileOlderPosts(w.deps)
    assert.deepEqual(await w.waitingPages(), [job])

    w.reader.failures = 2
    await w.drain()
    assert.equal(
        w.eventsNamed("source.olderPosts").at(-1)?.state,
        "unreachable",
    )
})

test("an unreadable cursor on the last retry still gets its restart from the newest page", async () => {
    const w = await failedWorld()
    for (let day = 0; day < 2; day += 1) {
        w.advance(OLDER_POSTS_RETRY_AFTER_MS)
        await reconcileOlderPosts(w.deps)
        w.reader.failures = 3
        await w.drain()
    }
    const readPage = w.reader.readPage
    w.reader.readPage = async (rssLink, cursor) => {
        if (cursor !== undefined) throw new InvalidOlderPostsCursor()
        return readPage(rssLink, cursor)
    }
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(w.deps)
    await w.drain()
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "failed")
    assert.equal(history?.cursor, undefined)

    w.reader.readPage = readPage
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(w.deps)
    await w.drain()
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "complete",
    )
})

test("an unreadable cursor on a reader's retry says it tries again the next day", async () => {
    const w = await unreachableWorld()
    w.reader.readPage = async () => {
        throw new InvalidOlderPostsCursor()
    }
    w.advance(60_000)
    await w.hook.retry(CHANNEL)
    await w.drain()
    assert.equal(w.eventsNamed("source.olderPosts").at(-1)?.state, "failed")
})

test("only a reader's retry of a stopped load is marked as one a reader waits for", async () => {
    const failed = await failedWorld()
    failed.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(failed.deps)
    assert.equal((await failed.waitingPages())[0]?.readerWaiting, undefined)

    const stopped = await unreachableWorld()
    stopped.advance(60_000)
    await stopped.hook.retry(CHANNEL)
    assert.equal((await stopped.waitingPages())[0]?.readerWaiting, true)
    // Once a page stores, the load goes on at the usual pace.
    await stopped.runPages(1)
    assert.equal((await stopped.waitingPages())[0]?.readerWaiting, undefined)
})

/** The state after the first failure and five daily retries that end in `fault`. */
async function retriesEndingIn(fault: "source" | "ours") {
    const w = await failedWorld()
    for (let day = 0; day < 5; day += 1) {
        w.advance(OLDER_POSTS_RETRY_AFTER_MS)
        await reconcileOlderPosts(w.deps)
        const job = await takePage(w)
        if (!job) break
        await failOlderPosts(job, "failed", w.deps, { fault })
    }
    return (await w.repositories.sourceHistories.find(CHANNEL))?.state
}

test("our own failures (key, quota) never stop a load; the Source's own do", async () => {
    assert.equal(await retriesEndingIn("ours"), "failed")
    assert.equal(await retriesEndingIn("source"), "unreachable")
})

test("a missing reader (its key removed) never stops a load", async () => {
    const w = await failedWorld()
    const readers = { readerFor: () => undefined }
    for (let day = 0; day < 5; day += 1) {
        w.advance(OLDER_POSTS_RETRY_AFTER_MS)
        await reconcileOlderPosts(w.deps)
        const job = await takePage(w)
        assert.ok(job)
        await loadOlderPostsPage(job, { ...w.deps, readers })
    }
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "failed",
    )
})

test("an error while storing a page is ours, one while reading it is not", async () => {
    const w = await failedWorld()
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(w.deps)
    const job = (await takePage(w))!
    const fault = async (deps: OlderPostsDeps) =>
        faultOf(await loadOlderPostsPage(job, deps).catch((error) => error))
    const broken = async () => {
        throw new Error("statement timeout")
    }
    assert.equal(
        await fault({
            ...w.deps,
            posts: replacing(w.deps.posts, { addOlder: broken }),
        }),
        "ours",
    )
    w.reader.failures = 1
    assert.equal(await fault(w.deps), "unclear")
})

test("Sources reached before an outage of ours do not stop a load", async () => {
    for (const [hoursBefore, state] of [
        [3, "failed"],
        [0.5, "unreachable"],
    ] as const) {
        const w = await failedWorld()
        for (let day = 0; day < 3; day += 1) {
            w.advance(OLDER_POSTS_RETRY_AFTER_MS)
            await reconcileOlderPosts(w.deps)
            const job = (await takePage(w))!
            const last = day === 2
            if (last)
                await w.repositories.sources.save(
                    new Source({
                        rssLink: OTHER_SOURCE,
                        lastFetchAt: new Date(
                            w.now().getTime() - hoursBefore * 3_600_000,
                        ),
                    }),
                )
            await failOlderPosts(job, "no answer", w.deps, {
                fault: last ? "unclear" : "source",
            })
        }
        const history = await w.repositories.sourceHistories.find(CHANNEL)
        assert.equal(history?.state, state)
    }
})

test("a platform that fails for its other Sources too does not stop a load", async () => {
    for (const [error, state] of [
        ["Provider answered 403", "failed"],
        [undefined, "unreachable"],
    ] as const) {
        const w = await failedWorld()
        for (let day = 0; day < 5; day += 1) {
            w.advance(OLDER_POSTS_RETRY_AFTER_MS)
            await w.repositories.sources.save(
                new Source({
                    rssLink: youtubeFeedLink("UCneighbour"),
                    lastFetchAt: w.now(),
                    refreshState: { attemptAt: w.now().getTime(), error },
                }),
            )
            await reconcileOlderPosts(w.deps)
            const job = await takePage(w)
            if (!job) break
            await failOlderPosts(job, "failed", w.deps, { fault: "source" })
        }
        const history = await w.repositories.sourceHistories.find(CHANNEL)
        assert.equal(history?.state, state)
    }
})

test("a neighbour read before an outage of ours does not stop a load", async () => {
    const w = await failedWorld()
    for (let day = 0; day < 5; day += 1) {
        w.advance(OLDER_POSTS_RETRY_AFTER_MS)
        const readAt = new Date(w.now().getTime() - 3 * 3_600_000)
        await w.repositories.sources.save(
            new Source({
                rssLink: youtubeFeedLink("UCneighbour"),
                lastFetchAt: readAt,
                refreshState: { attemptAt: readAt.getTime() },
            }),
        )
        await reconcileOlderPosts(w.deps)
        const job = await takePage(w)
        if (!job) break
        await failOlderPosts(job, "no answer", w.deps, { fault: "unclear" })
    }
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "failed")
})

test("a reader's retry does not wait out a site's wait: it ends, to try again the next day", async () => {
    const w = await unreachableWorld()
    w.advance(60_000)
    await w.hook.retry(CHANNEL)
    await w.deps.siteWaits.hold(
        siteOf(CHANNEL),
        new Date(w.deps.now().getTime() + 3_600_000),
    )
    await w.runPages(1)
    assert.deepEqual(await w.waitingPages(), [])
    assert.equal(
        (await w.repositories.sourceHistories.find(CHANNEL))?.state,
        "failed",
    )
    assert.equal(w.eventsNamed("source.olderPosts").at(-1)?.state, "failed")
})

/** Serves `pages` by cursor number; `follow` gives the number after one. */
function loopingReader(
    w: Awaited<ReturnType<typeof world>>,
    pageAt: (position: number) => Post[],
    follow: (position: number) => number,
) {
    w.reader.readPage = async (_rssLink, cursor) => {
        w.reader.cursors.push(cursor)
        // Fails the test instead of hanging it when the load never ends.
        assert.ok(w.reader.cursors.length <= 40, "the load goes on forever")
        const position = Number(cursor ?? 0)
        return {
            items: fetchedItems(pageAt(position)),
            next: String(follow(position)),
        }
    }
}

/** The load ended as a loop: complete, keeping `stored` Posts, with one warning. */
async function assertEndedAsLoop(
    w: Awaited<ReturnType<typeof world>>,
    stored: number,
) {
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "complete")
    assert.equal(
        (await w.repositories.posts.listByLink(CHANNEL)).length,
        stored,
    )
    assert.deepEqual(await w.waitingPages(), [])
    assert.equal(w.eventsNamed("source.olderPosts").at(-1)?.state, "complete")
    const warnings = w.warnings()
    assert.equal(warnings.length, 1)
    assert.match(warnings[0]!.message, /repeated/)
    assert.equal((warnings[0]!.details as { rssLink: string }).rssLink, CHANNEL)
}

test("a provider that cycles between cursors ends the load, which keeps its Posts (#82)", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    // 0 → 1 → 2 → 1 → 2 …
    loopingReader(
        w,
        (position) => videos(10, w.startedAt, position * 10),
        (position) => (position === 1 ? 2 : 1),
    )
    await w.drain()
    await assertEndedAsLoop(w, 30)
})

test("a provider that gives the same page for ever new cursors ends the load (#82)", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    loopingReader(
        w,
        () => videos(10, w.startedAt),
        (position) => position + 1,
    )
    await w.drain()
    await assertEndedAsLoop(w, 10)
    assert.deepEqual(w.reader.cursors, [undefined, "1"])
})

test("a loop that begins after some good pages ends the load, across restarts between its pages (#82)", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    loopingReader(
        w,
        (position) => videos(10, w.startedAt, Math.min(position, 5) * 10),
        (position) => position + 1,
    )
    // One worker per page: only what is stored carries over.
    while ((await w.waitingPages()).length > 0) await w.runPages(1)
    await assertEndedAsLoop(w, 60)
})

test("a load whose first pages polling already stored is not taken for a loop (#82)", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    w.feed(videos(100, w.startedAt))
    await w.poll()
    await w.drain()
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "complete")
    assert.equal(history?.loaded, 120)
    assert.deepEqual(w.warnings(), [])
})

test("a restart from the newest page reads every page again without ending as a loop (#82)", async () => {
    const w = await world()
    await w.setUp()
    await w.subscribe(USER_ID)
    await w.runPages(2)
    const readPage = w.reader.readPage
    w.reader.readPage = async () => {
        throw new InvalidOlderPostsCursor()
    }
    await w.drain()
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(w.deps)
    await w.drain()
    w.reader.readPage = readPage
    w.reader.cursors.length = 0
    w.advance(OLDER_POSTS_RETRY_AFTER_MS)
    await reconcileOlderPosts(w.deps)
    await w.drain()

    assert.deepEqual(w.reader.cursors, [undefined, "50", "100"])
    const history = await w.repositories.sourceHistories.find(CHANNEL)
    assert.equal(history?.state, "complete")
    assert.equal(history?.loaded, 120)
    assert.deepEqual(w.warnings(), [])
})
