import type { JobsOptions } from "bullmq"
import type { JobName, QueueName } from "../../domain/events/catalog.js"

/** The queue each job runs on. */
export const JOB_QUEUES: Record<JobName, QueueName> = {
    "crawl.run": "crawl",
    "digest.tick": "digest",
    "email.deliver": "email",
    // Its own queue: a slow push service never delays emails.
    "push.deliver": "push",
    "image.archive": "images",
    "image.backfill": "images",
    "delivery.reconcile": "reconcile",
    // Its own queue: a large load never delays the crawl or its Notifications.
    "history.page": "history",
    "history.reconcile": "reconcile",
    // Its own queue: a long catch-up never delays another job.
    "search.sync": "search",
    // Its own queue: a file of thousands of feeds never delays another job.
    "import.run": "imports",
    "import.reconcile": "reconcile",
    "platforms.watch": "reconcile",
    // Its own queue: a slow hub never delays another job.
    "notices.ask": "notices",
    // Its own queue: a slow site's pages never delay another job.
    "post.article": "articles",
}

/** Retry delays of 2 s, 4 s, 8 s, ... between attempts. */
export const EXPONENTIAL_BACKOFF = {
    type: "exponential",
    delay: 2_000,
} as const

export const DEFAULT_ATTEMPTS = 5

/**
 * Defaults for every queue. A job that fails its last attempt stays in the
 * failed set, which is the dead-letter state: it is kept for inspection in
 * Bull Board, counted by the dead-letter metric and can be retried by hand.
 */
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
    attempts: DEFAULT_ATTEMPTS,
    backoff: EXPONENTIAL_BACKOFF,
    removeOnComplete: { age: 24 * 60 * 60, count: 1_000 },
    removeOnFail: { count: 10_000 },
}

/**
 * A stable job ID built from the job name and the identity of its work, so
 * adding the same work twice (from two instances, a retry or a reconciler
 * sweep) keeps a single job. Parts are URI-encoded and joined with `|`,
 * which also keeps BullMQ's reserved `:` out of the ID.
 */
export function deterministicJobId(
    jobName: JobName,
    ...parts: (string | number)[]
): string {
    if (parts.length === 0) {
        throw new Error("A deterministic job ID needs at least one part")
    }
    return [jobName, ...parts]
        .map((part) => encodeURIComponent(String(part)))
        .join("|")
}
