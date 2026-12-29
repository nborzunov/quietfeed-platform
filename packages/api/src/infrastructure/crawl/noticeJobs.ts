import { randomBytes } from "node:crypto"
import {
    keepNoticeLeases,
    type KeepNoticeLeasesDeps,
} from "../../application/sources/keepNoticeLeases.js"
import type { JobRuntime } from "../queue/jobRuntime.js"

export const NOTICES_ASK_EVERY_MS = 60 * 1000

/** Keeps the leases with the hub, on one instance at a time (`keepNoticeLeases`). */
export function registerNoticeJobs(
    jobs: JobRuntime,
    deps: Omit<KeepNoticeLeasesDeps, "randomKey">,
): void {
    jobs.configureQueue("notices", { concurrency: 1, globalConcurrency: 1 })
    jobs.handle("notices.ask", (_job, { signal }) =>
        keepNoticeLeases(
            { ...deps, randomKey: () => randomBytes(32).toString("hex") },
            () => new Date(),
            signal,
        ),
    )
    jobs.schedule({
        id: "notices.ask",
        jobName: "notices.ask",
        every: NOTICES_ASK_EVERY_MS,
    })
}
