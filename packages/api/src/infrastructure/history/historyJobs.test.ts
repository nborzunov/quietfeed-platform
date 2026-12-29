import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { OlderPostsReaders } from "../../application/feeds/olderPostsReader.js"
import type { OlderPostsDeps } from "../../application/sources/olderPosts.js"
import { Source } from "../../domain/sources/source.js"
import {
    OLDER_POSTS_RETRY_AFTER_MS,
    SourceHistory,
} from "../../domain/sources/sourceHistory.js"
import { testStorage } from "../../test/support/testStorage.js"
import {
    quietLog,
    testQueues,
    type TestQueues,
} from "../../test/support/testQueues.js"
import {
    nextPageJob,
    reconcileOlderPosts,
    type OlderPostsPageJob,
} from "../../application/sources/olderPosts.js"
import {
    bullmqOlderPostsQueue,
    historyPageJobId,
    pageRate,
    registerHistoryJobs,
} from "./historyJobs.js"
import { featuresOff } from "../../test/support/featuresOff.js"

async function eventually(
    check: () => void | Promise<void>,
    timeoutMs = 15_000,
) {
    const deadline = Date.now() + timeoutMs
    for (;;) {
        try {
            await check()
            return
        } catch (error) {
            if (Date.now() > deadline) throw error
            await sleep(50)
        }
    }
}

test("a page a reader waits for gives up within a minute, any other after about an hour", async () => {
    const queues = await testQueues()
    const queue = bullmqOlderPostsQueue(queues.jobs)
    const page = { rssLink: "https://example.com/feed", load: 1, page: 1 }
    await queue.enqueuePage({ ...page, retryOf: 2, readerWaiting: true })
    await queue.enqueuePage({ ...page, retryOf: 3 })
    const [readerWaits, later] = (
        await queues.waiting<OlderPostsPageJob>("history")
    )
        .sort((a, b) => a.data.retryOf! - b.data.retryOf!)
        .map(({ opts }) => {
            const { delay } = opts.backoff as { delay: number }
            return delay * (2 ** (opts.attempts! - 1) - 1)
        })
    assert.ok(readerWaits! > 0 && readerWaits! <= 60_000, String(readerWaits))
    assert.ok(later! > 3_600_000)
})

test("page rates become BullMQ limiter windows", () => {
    assert.deepEqual(pageRate(2), { max: 2, duration: 1_000 })
    assert.deepEqual(pageRate(0.5), { max: 1, duration: 2_000 })
    assert.throws(() => pageRate(0))
})

const STARTED_AT = new Date("2026-12-08T10:00:00Z")

/** Page `page` of the load the test world starts. */
function pageOf(rssLink: string, page = 0): OlderPostsPageJob {
    return { rssLink, load: STARTED_AT.getTime(), page }
}

/** Loads of `count` Sources, each one page long, read by a reader that records its runs. */
async function loads(
    count: number,
    options: { pageMs?: number; fail?: boolean; abortable?: boolean } = {},
) {
    const links = Array.from(
        { length: count },
        (_, index) =>
            `https://www.youtube.com/feeds/videos.xml?channel_id=UC${index}`,
    )
    const startedAt = STARTED_AT
    const store = await testStorage({
        sources: links.map(
            (rssLink) => new Source({ rssLink, lastFetchAt: startedAt }),
        ),
        sourceHistories: links.map((rssLink) =>
            SourceHistory.start(rssLink, startedAt),
        ),
    })
    const runs: { start: number; end: number }[] = []
    /** Sources in the order their pages started. */
    const order: string[] = []
    let active = 0
    let maxActive = 0
    let started = 0
    const gate = { open: undefined as Promise<void> | undefined }
    /** The provider fails while `fail`; `now` is the clock the load reads. */
    const control = { fail: options.fail ?? false, now: startedAt }
    const readers: OlderPostsReaders = {
        readerFor: () => ({
            async readPage(link, _cursor, read) {
                const start = Date.now()
                order.push(link)
                started++
                active++
                maxActive = Math.max(maxActive, active)
                try {
                    if (options.abortable)
                        await new Promise<void>((_resolve, reject) => {
                            read?.signal?.addEventListener("abort", () =>
                                reject(new Error("aborted")),
                            )
                        })
                    if (gate.open) await gate.open
                    await sleep(options.pageMs ?? 20)
                    if (control.fail) throw new Error("quotaExceeded")
                    return { items: [] }
                } finally {
                    active--
                    runs.push({ start, end: Date.now() })
                }
            },
        }),
    }
    return {
        links,
        store,
        runs,
        order,
        gate,
        control,
        maxActive: () => maxActive,
        started: () => started,
        deps(queue: OlderPostsDeps["queue"]): OlderPostsDeps {
            return {
                histories: store.sourceHistories,
                sources: store.sources,
                siteWaits: store.siteWaits,
                platformsOff: featuresOff.platformsOff,
                videoLengths: featuresOff.videoLengths,
                posts: store.posts,
                readers,
                queue,
                transaction: store.transaction,
                images: featuresOff.images,
                events: featuresOff.events,
                log: quietLog,
                now: () => control.now,
            }
        },
    }
}

/**
 * BullMQ's limit counts pages in windows of a second, each opened by a page,
 * so `count` pages take a new window for every two. The times are Redis's own,
 * so a slow test process or query cannot move them.
 */
async function assertPaced(queues: TestQueues, count: number) {
    const starts = await queues.startTimes("history")
    assert.equal(starts.length, count)
    for (const [index, start] of starts.entries())
        assert.ok(
            start - starts[0]! >= Math.floor(index / 2) * 1_000,
            `more than two pages started within a second: ${starts.join(", ")}`,
        )
}

describe("older-Posts queue", () => {
    test("two instances run one page at a time, at most two pages a second", async () => {
        const queues = await testQueues()
        const world = await loads(6)
        for (const _ of [0, 1]) {
            const jobs = queues.instance()
            registerHistoryJobs(jobs, world.deps(bullmqOlderPostsQueue(jobs)), {
                log: quietLog,
                pagesPerSecond: 2,
            })
            jobs.start()
            await jobs.schedulersReady()
        }
        const queue = bullmqOlderPostsQueue(queues.jobs)
        for (const rssLink of world.links)
            await queue.enqueuePage(pageOf(rssLink))

        await eventually(() => assert.equal(world.runs.length, 6))
        assert.equal(world.maxActive(), 1)
        await assertPaced(queues, 6)
        for (const rssLink of world.links)
            assert.equal(
                (await world.store.sourceHistories.find(rssLink))?.state,
                "complete",
            )
    })

    test("a page waits out its site's wait without spending an attempt", async () => {
        const queues = await testQueues()
        const world = await loads(1)
        Object.defineProperty(world.control, "now", { get: () => new Date() })
        const [link] = world.links
        const until = new Date(Date.now() + 700)
        await world.store.siteWaits.hold("youtube.com", until)
        const jobs = queues.instance()
        const queue = bullmqOlderPostsQueue(jobs)
        registerHistoryJobs(jobs, world.deps(queue), {
            log: quietLog,
            pagesPerSecond: 100,
        })
        jobs.start()
        await queue.enqueuePage(pageOf(link!))
        await eventually(() => assert.equal(world.runs.length, 1))
        assert.ok(world.runs[0]!.start >= until.getTime())
        await eventually(async () => {
            const job = await jobs
                .queue("history")
                .getJob(historyPageJobId(pageOf(link!)))
            assert.equal(await job?.getState(), "completed")
            assert.equal(job?.attemptsMade, 1)
        })
        assert.equal(
            (await world.store.sourceHistories.find(link!))?.state,
            "complete",
        )
    })

    test("a hurried page runs before the other waiting pages, at most two pages a second", async (t) => {
        const queues = await testQueues()
        const world = await loads(5)
        let release!: () => void
        world.gate.open = new Promise<void>((resolve) => {
            release = resolve
        })
        // A failed check must not leave the page, and so the run, waiting.
        t.after(() => release())
        const jobs = queues.instance()
        const queue = bullmqOlderPostsQueue(jobs)
        registerHistoryJobs(jobs, world.deps(queue), {
            log: quietLog,
            pagesPerSecond: 2,
        })
        jobs.start()
        await jobs.schedulersReady()
        for (const rssLink of world.links)
            await queue.enqueuePage(pageOf(rssLink))
        await eventually(() => assert.equal(world.started(), 1))

        const [first, ...waiting] = world.links
        // Already running: left where it is.
        await queue.hurryPage(pageOf(first!))
        await queue.hurryPage(pageOf(waiting.at(-1)!))
        release()

        await eventually(() => assert.equal(world.runs.length, 5))
        assert.deepEqual(world.order, [
            first,
            waiting.at(-1),
            ...waiting.slice(0, -1),
        ])
        await assertPaced(queues, 5)
    })

    test("a retry a reader waits for runs before the waiting pages, its second try too", async () => {
        const queues = await testQueues()
        const world = await loads(8, { pageMs: 100, fail: true })
        const jobs = queues.instance()
        const queue = bullmqOlderPostsQueue(jobs, {
            attempts: 2,
            backoffMs: 300,
        })
        registerHistoryJobs(jobs, world.deps(queue), {
            log: quietLog,
            pagesPerSecond: 4,
        })
        const [stopped, ...others] = world.links
        const failed = [1, 2, 3, 4].reduce(
            (load) => load.fail("down", STARTED_AT),
            SourceHistory.start(stopped!, STARTED_AT),
        )
        const retry = failed.retryForReader(STARTED_AT)!
        await world.store.sourceHistories.save(retry)
        for (const rssLink of others) await queue.enqueuePage(pageOf(rssLink))
        await queue.enqueuePage(nextPageJob(retry))
        jobs.start()
        await jobs.schedulersReady()

        await eventually(() => assert.ok(world.order.length >= 6))
        assert.equal(world.order[0], stopped)
        const second = world.order.indexOf(stopped!, 1)
        assert.ok(second > 0 && second <= 4, world.order.join(" "))
    })

    test("a hurried page whose job was lost is queued again at the front", async () => {
        const queues = await testQueues()
        const world = await loads(1)
        const jobs = queues.instance()
        const queue = bullmqOlderPostsQueue(jobs)
        const [link] = world.links

        await queue.hurryPage(pageOf(link!))

        const job = await jobs
            .queue("history")
            .getJob(historyPageJobId(pageOf(link!)))
        assert.equal(await job?.isWaiting(), true)
    })

    test("a hurried page that waits for its retry keeps waiting", async () => {
        const queues = await testQueues()
        const world = await loads(1, { fail: true })
        const queue = bullmqOlderPostsQueue(queues.jobs, {
            attempts: 2,
            backoffMs: 60_000,
        })
        const page = pageOf(world.links[0]!)
        await queue.enqueuePage(page)
        await queues.work(
            (jobs) =>
                registerHistoryJobs(jobs, world.deps(queue), { log: quietLog }),
            { runs: 1 },
        )

        await queue.hurryPage(page)

        const job = await queues.jobs
            .queue("history")
            .getJob(historyPageJobId(page))
        assert.equal(await job?.getState(), "delayed")
    })

    test("a page that waits on its provider does not delay the crawl", async (t) => {
        const queues = await testQueues()
        const world = await loads(1)
        let release!: () => void
        world.gate.open = new Promise<void>((resolve) => {
            release = resolve
        })
        // A failed check must not leave the page, and so the run, waiting.
        t.after(() => release())
        const jobs = queues.instance()
        registerHistoryJobs(jobs, world.deps(bullmqOlderPostsQueue(jobs)), {
            log: quietLog,
        })
        let crawled = 0
        jobs.handle("crawl.run", async () => {
            crawled++
        })
        jobs.start()
        await jobs.schedulersReady()
        await bullmqOlderPostsQueue(jobs).enqueuePage(pageOf(world.links[0]!))
        await sleep(200)
        await jobs.enqueue("crawl.run", {})

        await eventually(() => assert.equal(crawled, 1))
        assert.equal(world.runs.length, 0)
        release()
        await eventually(() => assert.equal(world.runs.length, 1))
    })

    test("a page that fails its last attempt ends the load as failed", async () => {
        const queues = await testQueues()
        const world = await loads(1, { fail: true })
        const jobs = queues.instance()
        registerHistoryJobs(jobs, world.deps(bullmqOlderPostsQueue(jobs)), {
            log: quietLog,
        })
        jobs.start()
        await jobs.schedulersReady()
        const [rssLink] = world.links
        await jobs.enqueue("history.page", pageOf(rssLink!), {
            jobId: historyPageJobId(pageOf(rssLink!)),
            attempts: 2,
            backoff: { type: "fixed", delay: 50 },
        })

        await eventually(async () => {
            const history = await world.store.sourceHistories.find(rssLink!)
            assert.equal(history?.state, "failed")
            assert.equal(history?.error, "quotaExceeded")
        })
        assert.equal(world.runs.length, 2)
    })

    test("a page that died without recording its failure ends as failed at the next reconcile", async () => {
        const queues = await testQueues()
        const world = await loads(1, { fail: true })
        const jobs = queues.instance()
        const queue = bullmqOlderPostsQueue(jobs, {
            attempts: 1,
            backoffMs: 10,
        })
        const deps = world.deps(queue)
        // Recording the failure fails too (a database blip).
        const failing = {
            ...deps,
            transaction: async () => {
                throw new Error("database unavailable")
            },
        }
        registerHistoryJobs(jobs, failing, { log: quietLog })
        jobs.start()
        await jobs.schedulersReady()
        const [rssLink] = world.links

        await queue.enqueuePage(pageOf(rssLink!))
        await eventually(async () =>
            assert.equal(await queue.pageFailed(pageOf(rssLink!)), true),
        )
        assert.equal(
            (await world.store.sourceHistories.find(rssLink!))?.state,
            "loading",
        )

        assert.equal(await reconcileOlderPosts(deps), 0)
        assert.equal(
            (await world.store.sourceHistories.find(rssLink!))?.state,
            "failed",
        )
        // The dead-lettered job stays counted.
        assert.equal(await jobs.queue("history").getFailedCount(), 1)
    })

    test("a failed load is retried a day later by a job of its own, though the failed job stays", async () => {
        const queues = await testQueues()
        const world = await loads(1, { fail: true })
        const jobs = queues.instance()
        const queue = bullmqOlderPostsQueue(jobs, {
            attempts: 1,
            backoffMs: 10,
        })
        const deps = world.deps(queue)
        registerHistoryJobs(jobs, deps, { log: quietLog })
        jobs.start()
        await jobs.schedulersReady()
        const [rssLink] = world.links

        await queue.enqueuePage(pageOf(rssLink!))
        await eventually(async () =>
            assert.equal(
                (await world.store.sourceHistories.find(rssLink!))?.state,
                "failed",
            ),
        )
        assert.equal(await reconcileOlderPosts(deps), 0)

        world.control.fail = false
        world.control.now = new Date(
            STARTED_AT.getTime() + OLDER_POSTS_RETRY_AFTER_MS,
        )
        assert.equal(await reconcileOlderPosts(deps), 1)

        await eventually(async () =>
            assert.equal(
                (await world.store.sourceHistories.find(rssLink!))?.state,
                "complete",
            ),
        )
        assert.equal(world.runs.length, 2)
        assert.equal(await jobs.queue("history").getFailedCount(), 1)
        const retry = await jobs.queue("history").getJob(
            historyPageJobId({
                ...pageOf(rssLink!),
                retryOf: STARTED_AT.getTime(),
            }),
        )
        assert.equal(await retry?.isCompleted(), true)
    })

    test("a finished job of an earlier load of the Source never blocks the current load", async () => {
        const queues = await testQueues()
        const world = await loads(1)
        const jobs = queues.instance()
        const queue = bullmqOlderPostsQueue(jobs)
        registerHistoryJobs(jobs, world.deps(queue), { log: quietLog })
        jobs.start()
        await jobs.schedulersReady()
        const [rssLink] = world.links
        const earlier = {
            ...pageOf(rssLink!),
            load: STARTED_AT.getTime() - 60_000,
        }

        const history = jobs.queue("history")
        await queue.enqueuePage(earlier)
        await eventually(async () => {
            const job = await history.getJob(historyPageJobId(earlier))
            assert.equal(await job?.getState(), "completed")
            // It read nothing and changed nothing: the load is not its own.
            assert.deepEqual(job?.returnvalue, { status: "skipped" })
        })

        await queue.enqueuePage(pageOf(rssLink!))
        await eventually(async () => {
            const job = await history.getJob(historyPageJobId(pageOf(rssLink!)))
            assert.equal(job?.returnvalue?.status, "stored")
        })
        assert.equal(world.runs.length, 1)
    })

    test("a shutdown puts the running page back without spending an attempt", async () => {
        const queues = await testQueues()
        const world = await loads(1, { abortable: true })
        const jobs = queues.instance()
        const queue = bullmqOlderPostsQueue(jobs, {
            attempts: 1,
            backoffMs: 10,
        })
        registerHistoryJobs(jobs, world.deps(queue), { log: quietLog })
        jobs.start()
        await jobs.schedulersReady()
        const [rssLink] = world.links
        await queue.enqueuePage(pageOf(rssLink!))
        await eventually(() => assert.equal(world.started(), 1))

        await jobs.close()

        const other = queues.instance()
        const job = await other
            .queue("history")
            .getJob(historyPageJobId(pageOf(rssLink!)))
        assert.equal(await job?.getState(), "delayed")
        assert.equal(job?.attemptsMade, 0)
        assert.equal(
            (await world.store.sourceHistories.find(rssLink!))?.state,
            "loading",
        )
    })
})
