/**
 * The one place that names cross-instance events, queues and jobs.
 * Payload types are owned by `./payloads.ts`.
 */

export const EVENT_NAMES = [
    "notification.created",
    "unread.changed",
    "source.refreshState",
    "posts.discovered",
    "userPost.changed",
] as const

export type EventName = (typeof EVENT_NAMES)[number]

/**
 * Placeholder until `EventPayloads` from `./payloads.ts` replaces it.
 * Payloads cross Redis as JSON, so they must be JSON-serializable.
 */
export type AppEventMap = Record<EventName, unknown>

export const QUEUE_NAMES = [
    "crawl",
    "digest",
    "email",
    "images",
    "reconcile",
] as const

export type QueueName = (typeof QUEUE_NAMES)[number]

export const JOB_NAMES = [
    "crawl.run",
    "digest.tick",
    "email.deliver",
    "image.archive",
    "image.backfill",
    "delivery.reconcile",
] as const

export type JobName = (typeof JOB_NAMES)[number]
