import type { JobHandler, JobRuntime, JobSchedule } from "./jobRuntime.js"

/** Every minute, in UTC; the handler decides which users are due. */
export const DIGEST_TICK_SCHEDULE: JobSchedule = {
    id: "digest.tick",
    jobName: "digest.tick",
    pattern: "* * * * *",
}

/**
 * Registers the digest tick: one run per minute across all instances.
 * The default handler does nothing until digests are built.
 */
export function registerDigestTick(
    jobs: JobRuntime,
    handler: JobHandler = async () => undefined,
): void {
    jobs.configureQueue("digest", { concurrency: 1, globalConcurrency: 1 })
    jobs.handle("digest.tick", handler)
    jobs.schedule(DIGEST_TICK_SCHEDULE)
}
