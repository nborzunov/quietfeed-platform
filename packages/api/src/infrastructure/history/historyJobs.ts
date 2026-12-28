import { DelayedError } from "bullmq"
import {
    failOlderPosts,
    loadOlderPostsPage,
    reconcileOlderPosts,
    type OlderPostsDeps,
    type OlderPostsPageJob,
    type OlderPostsQueue,
} from "../../application/sources/olderPosts.js"
import { faultOf } from "../../domain/sources/refreshPolicy.js"
import type { JobLog, JobRuntime } from "../queue/jobRuntime.js"
import { deterministicJobId } from "../queue/jobs.js"

export type HistoryPageJobData = OlderPostsPageJob

export const DEFAULT_OLDER_POSTS_PAGES_PER_SECOND = 2
export const HISTORY_RECONCILE_EVERY_MS = 5 * 60 * 1000

/**
 * A page retries for about an hour (30 s, 1 min, 2 min … 32 min) before the
 * load is recorded as failed: long enough for a provider outage or a short
 * quota window, not for a daily quota reset. The reconciler retries a failed
 * load a day later (`OLDER_POSTS_RETRY_AFTER_MS`), with the same attempts.
 */
export const HISTORY_PAGE_ATTEMPTS = 8
/** A retry a reader waits for: a second try 30 s later, then it stops again. */
const READER_RETRY_ATTEMPTS = 2
const HISTORY_PAGE_BACKOFF = { type: "exponential", delay: 30_000 } as const

/**
 * Background pages wait behind any page a reader waits for, which has no
 * priority number and so runs first, also when its second try comes due.
 */
const BACKGROUND_PRIORITY = 1

/** Jobs per window for BullMQ's limiter; fractions become a longer window. */
export function pageRate(pagesPerSecond: number): {
    max: number
    duration: number
} {
    if (!(pagesPerSecond > 0))
        throw new Error("Pages per second must be positive")
    if (pagesPerSecond >= 1)
        return { max: Math.floor(pagesPerSecond), duration: 1_000 }
    return { max: 1, duration: Math.round(1_000 / pagesPerSecond) }
}

/**
 * One job per page of one load: (Source, load start, page), and for the
 * daily retry of a failed load also the failure it answers, so a retry never
 * collides with the page job that failed.
 */
export function historyPageJobId(job: OlderPostsPageJob): string {
    if (job.retryOf === undefined)
        return deterministicJobId(
            "history.page",
            job.rssLink,
            job.load,
            job.page,
        )
    return deterministicJobId(
        "history.page",
        job.rssLink,
        job.load,
        job.page,
        "retry",
        job.retryOf,
    )
}

export function bullmqOlderPostsQueue(
    jobs: JobRuntime,
    retry: { attempts: number; backoffMs: number } = {
        attempts: HISTORY_PAGE_ATTEMPTS,
        backoffMs: HISTORY_PAGE_BACKOFF.delay,
    },
): OlderPostsQueue {
    const add = (page: OlderPostsPageJob, options: { lifo?: boolean } = {}) =>
        jobs.enqueue<HistoryPageJobData>(
            "history.page",
            {
                rssLink: page.rssLink,
                load: page.load,
                page: page.page,
                ...(page.retryOf !== undefined
                    ? { retryOf: page.retryOf }
                    : {}),
                ...(page.readerWaiting ? { readerWaiting: true } : {}),
            },
            {
                jobId: historyPageJobId(page),
                attempts: page.readerWaiting
                    ? Math.min(READER_RETRY_ATTEMPTS, retry.attempts)
                    : retry.attempts,
                backoff: {
                    ...HISTORY_PAGE_BACKOFF,
                    delay: retry.backoffMs,
                },
                ...(page.readerWaiting || options.lifo
                    ? {}
                    : { priority: BACKGROUND_PRIORITY }),
                ...options,
            },
        )
    return {
        async enqueuePage(page) {
            await add(page)
        },
        async hurryPage(page) {
            const job = await jobs
                .queue("history")
                .getJob(historyPageJobId(page))
            // Lost (Redis was down when it was due): queue it at the front.
            if (!job) return void (await add(page, { lifo: true }))
            // Running, retrying after a failure, or done: leave it be. The
            // worker's limiter still paces it with every other page.
            const state = await job.getState()
            if (state !== "waiting" && state !== "prioritized") return
            // To the front of the wait list; BullMQ leaves a job that just
            // became active where it is.
            await job.changePriority({ priority: 0, lifo: true })
        },
        async pageFailed(page) {
            const job = await jobs
                .queue("history")
                .getJob(historyPageJobId(page))
            if (!job) return false
            return job.isFailed()
        },
    }
}

/**
 * The older-Posts queue: one page per job, one job at a time across every
 * instance, at most `pagesPerSecond` pages started per second, on its own
 * queue so it never delays the crawl, and never touches a Source's polling
 * state or backoff. The reconciler re-queues loads whose next page was never
 * queued (Redis was down at the time), queues the daily retry of failed
 * loads, and ends as failed a load whose page job failed for good without
 * recording it.
 */
export function registerHistoryJobs(
    jobs: JobRuntime,
    deps: OlderPostsDeps,
    options: {
        log: JobLog
        pagesPerSecond?: number
        reconcileEveryMs?: number
    },
): void {
    jobs.configureQueue("history", {
        concurrency: 1,
        globalConcurrency: 1,
        rateLimit: pageRate(
            options.pagesPerSecond ?? DEFAULT_OLDER_POSTS_PAGES_PER_SECOND,
        ),
    })
    jobs.handle<HistoryPageJobData>(
        "history.page",
        async (job, { signal, token }) => {
            let result
            try {
                result = await loadOlderPostsPage(job.data, deps, { signal })
            } catch (error) {
                if (signal.aborted && token) {
                    // A shutdown is no verdict on the provider: the page runs
                    // again soon without spending one of its attempts.
                    await job.moveToDelayed(Date.now() + 1_000, token)
                    throw new DelayedError()
                }
                const lastAttempt =
                    job.attemptsMade + 1 >= (job.opts.attempts ?? 1)
                if (lastAttempt && !signal.aborted)
                    await failOlderPosts(
                        job.data,
                        error instanceof Error ? error.message : String(error),
                        deps,
                        { fault: faultOf(error) },
                    )
                throw error
            }
            if (result.status === "held") {
                // Its site asked us to wait: that spends no attempt either.
                if (token)
                    await job.moveToDelayed(result.until.getTime(), token)
                throw new DelayedError()
            }
            if (result.status !== "stored") return result
            return {
                status: result.status,
                state: result.history.state,
                loaded: result.history.loaded,
            }
        },
    )
    jobs.handle("history.reconcile", async () => {
        const queued = await reconcileOlderPosts(deps)
        if (queued > 0)
            options.log.debug({ queued }, "re-queued older-Posts pages")
        return { queued }
    })
    jobs.schedule({
        id: "history.reconcile",
        jobName: "history.reconcile",
        every: options.reconcileEveryMs ?? HISTORY_RECONCILE_EVERY_MS,
    })
}
