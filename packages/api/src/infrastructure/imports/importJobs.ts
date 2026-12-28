import { DelayedError } from "bullmq"
import {
    runImport,
    type ImportQueue,
    type RunImportDeps,
} from "../../application/imports/runImport.js"
import type { ImportRound } from "../../domain/imports/importRun.js"
import type { JobLog, JobRuntime } from "../queue/jobRuntime.js"
import { deterministicJobId } from "../queue/jobs.js"

export const IMPORT_RECONCILE_EVERY_MS = 5 * 60 * 1000
/** Imports that run at once; the others take turns with them. */
const IMPORTS_AT_ONCE = 3
/** How long an import waits when the API had no turn free to refresh its feed. */
const BUSY_RETRY_MS = 60_000
/** A feed that got no turn this many times is reported as failed. */
const BUSY_TRIES = 5

/** `busy`: the feed that got no turn, and how often in a row. */
type ImportJob = ImportRound & { busy?: { position: number; tries: number } }

export function bullmqImportQueue(jobs: JobRuntime): ImportQueue {
    return {
        async enqueueImport({ id, userId, round }) {
            const jobId = deterministicJobId("import.run", id, round)
            const known = await jobs.queue("imports").getJob(jobId)
            // Given up, it would keep the import from ever running again.
            if (known && (await known.isFailed())) await known.remove()
            await jobs.enqueue<ImportRound>(
                "import.run",
                { id, userId, round },
                { jobId },
            )
        },
    }
}

/**
 * Imports run on their own queue, a few feeds per turn: after a turn the job
 * goes to the back, so a file of thousands never holds up another reader's.
 * The reconciler queues every unfinished run whose job was lost or given up.
 */
export function registerImportJobs(
    jobs: JobRuntime,
    deps: RunImportDeps,
    options: { log: JobLog; feedsPerTurn?: number; busyRetryMs?: number },
): void {
    jobs.configureQueue("imports", {
        concurrency: IMPORTS_AT_ONCE,
        globalConcurrency: IMPORTS_AT_ONCE,
    })
    jobs.handle<ImportJob>("import.run", async (job, { signal, token }) => {
        const { busy, ...round } = job.data
        const status = await runImport(round, deps, {
            signal,
            giveUpOn:
                busy && busy.tries >= BUSY_TRIES - 1
                    ? busy.position
                    : undefined,
            feeds: options.feedsPerTurn ?? 10,
        })
        if (typeof status === "object") {
            const { busyAt: position } = status
            const tries = busy?.position === position ? busy.tries + 1 : 1
            await job.updateData({ ...round, busy: { position, tries } })
            const wait = options.busyRetryMs ?? BUSY_RETRY_MS
            await job.moveToDelayed(Date.now() + wait, token)
            throw new DelayedError()
        }
        if (status === "waiting") {
            // Its next turn, or a shutdown's restart, spends no attempt.
            await job.moveToDelayed(Date.now(), token)
            throw new DelayedError()
        }
        return { status }
    })
    jobs.handle("import.reconcile", async () => {
        const runs = await deps.importRuns.unfinished()
        const queue = bullmqImportQueue(jobs)
        for (const run of runs) await queue.enqueueImport(run)
        if (runs.length > 0)
            options.log.debug({ runs: runs.length }, "re-queued imports")
        return { queued: runs.length }
    })
    jobs.schedule({
        id: "import.reconcile",
        jobName: "import.reconcile",
        every: IMPORT_RECONCILE_EVERY_MS,
    })
}
