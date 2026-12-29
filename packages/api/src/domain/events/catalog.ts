/**
 * The one place that names cross-instance events, queues and jobs.
 * Payload types are owned by `./payloads.ts`.
 */

import type { EventPayloads } from "./payloads.js"

export const EVENT_NAMES = [
    "notification.created",
    "unread.changed",
    "source.refreshState",
    "source.olderPosts",
    "posts.discovered",
    "userPost.changed",
    "userPosts.readChanged",
    "import.progress",
] as const

export type EventName = (typeof EVENT_NAMES)[number]

/** Compile-time check: `EventPayloads` keys are exactly `EventName`. */
type Equal<A, B> =
    (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
        ? true
        : false
export const eventPayloadsMatchNames: Equal<keyof EventPayloads, EventName> =
    true

export const QUEUE_NAMES = [
    "crawl",
    "digest",
    "email",
    "push",
    "images",
    "reconcile",
    "history",
    "search",
    "imports",
    "articles",
    "notices",
] as const

export type QueueName = (typeof QUEUE_NAMES)[number]

export const JOB_NAMES = [
    "crawl.run",
    "digest.tick",
    "email.deliver",
    "push.deliver",
    "image.archive",
    "image.backfill",
    "delivery.reconcile",
    "history.page",
    "history.reconcile",
    "search.sync",
    "import.run",
    "import.reconcile",
    "platforms.watch",
    "notices.ask",
    "post.article",
] as const

export type JobName = (typeof JOB_NAMES)[number]
