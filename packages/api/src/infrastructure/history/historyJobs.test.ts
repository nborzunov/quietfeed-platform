import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { Redis } from "ioredis"
import type { OlderPostsReaders } from "../../application/feeds/olderPostsReader.js"
import type { OlderPostsDeps } from "../../application/sources/olderPosts.js"
import { Source } from "../../domain/sources/source.js"
import {
    OLDER_POSTS_RETRY_AFTER_MS,
    SourceHistory,
} from "../../domain/sources/sourceHistory.js"
import { testStorage } from "../../test/support/testStorage.js"
import {
    skipWithoutDocker,
    startRedisContainer,
    type RedisContainer,
} from "../../test/support/redisContainer.js"
import {
    nextPageJob,
    reconcileOlderPosts,
    type OlderPostsPageJob,
} from "../../application/sources/olderPosts.js"
import { JobRuntime } from "../queue/jobRuntime.js"
import {
    closeRedisConnection,
    createRedisConnection,
} from "../redis/redisConnection.js"
import {
    bullmqOlderPostsQueue,
    historyPageJobId,
    pageRate,
    registerHistoryJobs,
} from "./historyJobs.js"

const quiet = { debug() {}, info() {}, warn() {}, error() {} }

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
    const waits: number[] = []
    const queue = bullmqOlderPostsQueue({
        async enqueue(
            _name: string,
            _data: unknown,
            options: { attempts: number; backoff: { delay: number } },
        ) {
            const retries = options.attempts - 1
            waits.push(options.backoff.delay * (2 ** retries - 1))
        },
    } as unknown as JobRuntime)
    const page = { rssLink: "https://example.com/feed", load: 1, page: 1 }
    await queue.enqueuePage({ ...page, retryOf: 2, readerWaiting: true })
    await queue.enqueuePage({ ...page, retryOf: 2 })
    assert.ok(waits[0]! > 0 && waits[0]! <= 60_000, String(waits[0]))
    assert.ok(waits[1]! > 3_600_000)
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
                posts: store.posts,
                readers,
                queue,
                transaction: store.transaction,
                log: quiet,
                now: () => control.now,
            }
        },
    }
}

describe("older-Posts queue", { skip: skipWithoutDocker() }, () => {
    let redis: RedisContainer
    const connections: Redis[] = []
    const runtimes: JobRuntime[] = []

    function runtime(prefix: string): JobRuntime {
        const producer = createRedisConnection(redis.url, "producer")
        const worker = createRedisConnection(redis.url, "worker")
        connections.push(producer, worker)
        const jobs = new JobRuntime({
            producer,
            worker,
            prefix,
            log: quiet,
            retryDelayMs: 100,
        })
        runtimes.push(jobs)
        return jobs
    }

    before(async () => {
        redis = await startRedisContainer()
    })

    after(async () => {
        await Promise.all(runtimes.map((jobs) => jobs.close()))
        await Promise.all(connections.map(closeRedisConnection))
        redis?.remove()
    })

    test("two instances run one page at a time, at most two pages a second", async () => {
        const prefix = `t-${randomUUID()}`
        const world = await loads(6)
        for (const _ of [0, 1]) {
            const jobs = runtime(prefix)
            registerHistoryJobs(jobs, world.deps(bullmqOlderPostsQueue(jobs)), {
                log: quiet,
                pagesPerSecond: 2,
            })
            jobs.start()
            await jobs.schedulersReady()
        }
        const queue = bullmqOlderPostsQueue(runtimes.at(-1)!)
        for (const rssLink of world.links)
            await queue.enqueuePage(pageOf(rssLink))

        await eventually(() => assert.equal(world.runs.length, 6))
        assert.equal(world.maxActive(), 1)
        const starts = world.runs.map((run) => run.start).sort((a, b) => a - b)
        for (let index = 2; index < starts.length; index++)
            assert.ok(
                starts[index]! - starts[index - 2]! >= 950,
                `three pages started within a second: ${starts.join(", ")}`,
            )
        for (const rssLink of world.links)
            assert.equal(
                (await world.store.sourceHistories.find(rssLink))?.state,
                "complete",
            )
    })

    test("a hurried page runs before the other waiting pages, at most two pages a second", async () => {
        const prefix = `t-${randomUUID()}`
        const world = await loads(5)
        let release!: () => void
        world.gate.open = new Promise<void>((resolve) => {
            release = resolve
        })
        const jobs = runtime(prefix)
        const queue = bullmqOlderPostsQueue(jobs)
        registerHistoryJobs(jobs, world.deps(queue), {
            log: quiet,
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
        const starts = world.runs.map((run) => run.start).sort((a, b) => a - b)
        for (let index = 2; index < starts.length; index++)
            assert.ok(
                starts[index]! - starts[index - 2]! >= 950,
                `three pages started within a second: ${starts.join(", ")}`,
            )
    })

    test("a retry a reader waits for runs before the waiting pages, its second try too", async () => {
        const world = await loads(8, { pageMs: 100, fail: true })
        const jobs = runtime(`t-${randomUUID()}`)
        const queue = bullmqOlderPostsQueue(jobs, {
            attempts: 2,
            backoffMs: 300,
        })
        registerHistoryJobs(jobs, world.deps(queue), {
            log: quiet,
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
        const prefix = `t-${randomUUID()}`
        const world = await loads(1)
        const jobs = runtime(prefix)
        const queue = bullmqOlderPostsQueue(jobs)
        const [link] = world.links

        await queue.hurryPage(pageOf(link!))

        const job = await jobs
            .queue("history")
            .getJob(historyPageJobId(pageOf(link!)))
        assert.equal(await job?.isWaiting(), true)
    })

    test("a page that waits on its provider does not delay the crawl", async () => {
        const prefix = `t-${randomUUID()}`
        const world = await loads(1)
        let release!: () => void
        world.gate.open = new Promise<void>((resolve) => {
            release = resolve
        })
        const jobs = runtime(prefix)
        registerHistoryJobs(jobs, world.deps(bullmqOlderPostsQueue(jobs)), {
            log: quiet,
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
        const prefix = `t-${randomUUID()}`
        const world = await loads(1, { fail: true })
        const jobs = runtime(prefix)
        registerHistoryJobs(jobs, world.deps(bullmqOlderPostsQueue(jobs)), {
            log: quiet,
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
        const prefix = `t-${randomUUID()}`
        const world = await loads(1, { fail: true })
        const jobs = runtime(prefix)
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
        registerHistoryJobs(jobs, failing, { log: quiet })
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
        const prefix = `t-${randomUUID()}`
        const world = await loads(1, { fail: true })
        const jobs = runtime(prefix)
        const queue = bullmqOlderPostsQueue(jobs, {
            attempts: 1,
            backoffMs: 10,
        })
        const deps = world.deps(queue)
        registerHistoryJobs(jobs, deps, { log: quiet })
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
        const prefix = `t-${randomUUID()}`
        const world = await loads(1)
        const jobs = runtime(prefix)
        const queue = bullmqOlderPostsQueue(jobs)
        registerHistoryJobs(jobs, world.deps(queue), { log: quiet })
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
        const prefix = `t-${randomUUID()}`
        const world = await loads(1, { abortable: true })
        const jobs = runtime(prefix)
        const queue = bullmqOlderPostsQueue(jobs, {
            attempts: 1,
            backoffMs: 10,
        })
        registerHistoryJobs(jobs, world.deps(queue), { log: quiet })
        jobs.start()
        await jobs.schedulersReady()
        const [rssLink] = world.links
        await queue.enqueuePage(pageOf(rssLink!))
        await eventually(() => assert.equal(world.started(), 1))

        await jobs.close()

        const other = runtime(prefix)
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
