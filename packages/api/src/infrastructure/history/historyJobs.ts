import { DelayedError } from "bullmq"
import {
    failOlderPosts,
    loadOlderPostsPage,
    reconcileOlderPosts,
    type OlderPostsDeps,
    type OlderPostsQueue,
} from "../../application/sources/olderPosts.js"
import type { JobLog, JobRuntime } from "../queue/jobRuntime.js"
import { deterministicJobId } from "../queue/jobs.js"

export interface HistoryPageJobData {
    rssLink: string
    page: number
}

export const DEFAULT_OLDER_POSTS_PAGES_PER_SECOND = 2
export const HISTORY_RECONCILE_EVERY_MS = 5 * 60 * 1000

/**
 * A page retries for about an hour (30 s, 1 min, 2 min … 32 min) before the
 * load is recorded as failed: long enough for a provider outage or a short
 * quota window, not for a daily quota reset.
 */
export const HISTORY_PAGE_ATTEMPTS = 8
const HISTORY_PAGE_BACKOFF = { type: "exponential", delay: 30_000 } as const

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

export function historyPageJobId(rssLink: string, page: number): string {
    return deterministicJobId("history.page", rssLink, page)
}

export function bullmqOlderPostsQueue(
    jobs: JobRuntime,
    retry: { attempts: number; backoffMs: number } = {
        attempts: HISTORY_PAGE_ATTEMPTS,
        backoffMs: HISTORY_PAGE_BACKOFF.delay,
    },
): OlderPostsQueue {
    return {
        async enqueuePage(rssLink, page) {
            await jobs.enqueue<HistoryPageJobData>(
                "history.page",
                { rssLink, page },
                {
                    jobId: historyPageJobId(rssLink, page),
                    attempts: retry.attempts,
                    backoff: {
                        ...HISTORY_PAGE_BACKOFF,
                        delay: retry.backoffMs,
                    },
                },
            )
        },
        async pageFailed(rssLink, page, since) {
            const job = await jobs
                .queue("history")
                .getJob(historyPageJobId(rssLink, page))
            if (!job || !(await job.isFailed())) return false
            if (job.timestamp >= since.getTime()) return true
            // Left by an earlier load of this Source: free its id.
            await job.remove()
            return false
        },
    }
}

/**
 * The older-Posts queue: one page per job, one job at a time across every
 * instance, at most `pagesPerSecond` pages started per second, on its own
 * queue so it never delays the crawl. The reconciler re-queues loads whose
 * next page was never queued (Redis was down at the time), and ends as
 * failed a load whose page job failed for good without recording it.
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
                    )
                throw error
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
