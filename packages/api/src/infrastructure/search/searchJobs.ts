import {
    syncSearchIndex,
    type SearchSyncDeps,
} from "../../application/search/syncSearchIndex.js"
import {
    searchWatch,
    type SearchHealth,
    type SearchProblem,
} from "../../application/search/searchWatch.js"
import { SearchUnavailable } from "../../domain/search/postSearchIndex.js"
import type { JobLog, JobRuntime } from "../queue/jobRuntime.js"

export const SEARCH_SYNC_EVERY_MS = 5_000
const OUTAGE_LOG_INTERVAL_MS = 30_000

/**
 * Keeps the search index current: one run at a time across every instance, on
 * its own queue. The job exists without an index too (`deps` undefined), so
 * the schedule in Redis always has a handler. An outage never fails a run; the
 * changes wait in PostgreSQL and the next run tries again. One that lasts
 * reaches `report` (`searchWatch`).
 */
export function registerSearchJobs(
    jobs: JobRuntime,
    deps: Omit<SearchSyncDeps, "log"> | undefined,
    options: {
        log: JobLog
        everyMs?: number
        report?: (problem: SearchProblem) => void
        now?: () => number
    },
): void {
    const now = options.now ?? Date.now
    let lastOutageLog = -Infinity
    const watch = searchWatch({
        now,
        report: (problem) => {
            options.log.error({ problem }, "search needs attention")
            options.report?.(problem)
        },
    })
    jobs.configureQueue("search", { concurrency: 1, globalConcurrency: 1 })
    jobs.handle("search.sync", async (_job, { signal }) => {
        if (!deps) return
        const result = await syncSearchIndex(
            { ...deps, log: options.log },
            { signal },
        )
        if (
            result.unavailable &&
            now() - lastOutageLog >= OUTAGE_LOG_INTERVAL_MS
        ) {
            lastOutageLog = now()
            options.log.warn(
                { reason: result.unavailable },
                "search index is behind: Elasticsearch is unavailable",
            )
        }
        watch(await healthOf(deps, result.unavailable !== undefined))
        return result
    })
    jobs.schedule({
        id: "search.sync",
        jobName: "search.sync",
        every: options.everyMs ?? SEARCH_SYNC_EVERY_MS,
    })
}

async function healthOf(
    { changes, copies }: Omit<SearchSyncDeps, "log">,
    unavailable: boolean,
): Promise<SearchHealth> {
    const { oldestSeconds } = await changes.backlog()
    if (unavailable) return { index: "unavailable", oldestSeconds }
    try {
        return { index: await copies.state(), oldestSeconds }
    } catch (error) {
        if (!(error instanceof SearchUnavailable)) throw error
        return { index: "unavailable", oldestSeconds }
    }
}
