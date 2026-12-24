import {
    syncSearchIndex,
    type SearchSyncDeps,
} from "../../application/search/syncSearchIndex.js"
import type { JobLog, JobRuntime } from "../queue/jobRuntime.js"

export const SEARCH_SYNC_EVERY_MS = 5_000
const OUTAGE_LOG_INTERVAL_MS = 30_000

/**
 * Keeps the search index current: one run at a time across every instance, on
 * its own queue. The job exists without an index too (`deps` undefined), so
 * the schedule in Redis always has a handler. An outage never fails a run; the
 * changes wait in PostgreSQL and the next run tries again.
 */
export function registerSearchJobs(
    jobs: JobRuntime,
    deps: Omit<SearchSyncDeps, "log"> | undefined,
    options: { log: JobLog; everyMs?: number },
): void {
    let lastOutageLog = -Infinity
    jobs.configureQueue("search", { concurrency: 1, globalConcurrency: 1 })
    jobs.handle("search.sync", async (_job, { signal }) => {
        if (!deps) return
        const result = await syncSearchIndex(
            { ...deps, log: options.log },
            { signal },
        )
        if (
            result.unavailable &&
            Date.now() - lastOutageLog >= OUTAGE_LOG_INTERVAL_MS
        ) {
            lastOutageLog = Date.now()
            options.log.warn(
                { reason: result.unavailable },
                "search index is behind: Elasticsearch is unavailable",
            )
        }
        return result
    })
    jobs.schedule({
        id: "search.sync",
        jobName: "search.sync",
        every: options.everyMs ?? SEARCH_SYNC_EVERY_MS,
    })
}
