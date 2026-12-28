import { z } from "zod"
import { SOURCE_HISTORY_STATES } from "../sources/sourceHistory.js"

/*
 * Payloads of the cross-instance events (names live in `catalog.ts`, owned by the
 * event module). Payloads carry ids, counts and small state, never full records:
 * the SSE stream and the polling fallback both converge on the REST endpoints.
 *
 * Routing: every payload names its audience. User events carry `userId`; Source
 * refresh and older-Posts events are shared and carry the Source's `rssLink` (the Source id), and
 * the SSE endpoint forwards them to users with an active Subscription to it.
 */

const isoDateTime = z.iso.datetime({ offset: true })

export const notificationCreatedPayload = z.object({
    userId: z.string().min(1),
    notificationId: z.string().min(1),
    type: z.enum(["digest", "new_post", "new_posts_burst"]),
    createdAt: isoDateTime,
})

/** Unread counts changed: notification unread count, or Post unread counts. */
export const unreadChangedPayload = z.discriminatedUnion("kind", [
    z.object({
        userId: z.string().min(1),
        kind: z.literal("notifications"),
        unreadCount: z.number().int().nonnegative(),
        /**
         * Orders this count among the user's others (`UnreadNotificationCount`).
         * Always published; missing only in an event from an API instance that
         * predates it, during a rolling deploy.
         */
        unreadSequence: z.number().int().nonnegative().optional(),
    }),
    z.object({
        userId: z.string().min(1),
        kind: z.literal("posts"),
        /** Unread Posts across active Subscriptions (Subscriptions badge). */
        unreadTotal: z.number().int().nonnegative(),
        /** New counts of the Sources that changed; other Sources are unchanged. */
        sources: z.array(
            z.object({
                rssLink: z.string().min(1),
                unreadCount: z.number().int().nonnegative(),
            }),
        ),
    }),
])

/** Mirrors the `refresh` object of `GET /feed` timeline entries. */
export const refreshStateView = z.object({
    retryAt: z.number().optional(),
    error: z.string().optional(),
    dueAt: z.number().optional(),
    manualAt: z.number().optional(),
})

/** A Source refresh started or finished, by any user or the crawler. Shared per Source. */
export const sourceRefreshStatePayload = z.object({
    rssLink: z.string().min(1),
    status: z.enum(["refreshing", "succeeded", "failed"]),
    refresh: refreshStateView,
    lastFetchAt: isoDateTime.optional(),
})

/**
 * A Source's older Posts started loading or finished (complete, failed or
 * unreachable). Shared per Source, like `source.refreshState`: while loading,
 * readers show the Source as refreshing.
 */
export const sourceOlderPostsPayload = z.object({
    rssLink: z.string().min(1),
    state: z.enum(SOURCE_HISTORY_STATES),
    loaded: z.number().int().nonnegative(),
})

/** New Posts reached one user's Subscription (drives the "N new Posts" bar). */
export const postsDiscoveredPayload = z.object({
    userId: z.string().min(1),
    rssLink: z.string().min(1),
    postIds: z.array(z.string().min(1)).min(1),
})

/** A user's read, Favorite or Later state of one Post changed (cross-tab/device sync). */
export const userPostChangedPayload = z.object({
    userId: z.string().min(1),
    postId: z.string().min(1),
    rssLink: z.string().min(1),
    read: z.boolean(),
    favoriteAt: isoDateTime.nullable(),
    laterAt: isoDateTime.nullable(),
})

/**
 * Many of a user's Posts became read or unread at once (Mark all as read and its
 * Undo), in these Sources. It names no Posts (there may be thousands): other
 * tabs load their open list again. Counts follow in `unread.changed`.
 */
export const userPostsReadChangedPayload = z.object({
    userId: z.string().min(1),
    read: z.boolean(),
    rssLinks: z.array(z.string().min(1)).min(1),
    count: z.number().int().positive(),
})

/** A user's import run went on or finished; the report is read over REST. */
export const importProgressPayload = z.object({
    userId: z.string().min(1),
    runId: z.string().min(1),
    state: z.enum(["running", "finished"]),
    total: z.number().int().nonnegative(),
    done: z.number().int().nonnegative(),
    subscribed: z.number().int().nonnegative(),
    alreadySubscribed: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
})

export const eventPayloadSchemas = {
    "notification.created": notificationCreatedPayload,
    "unread.changed": unreadChangedPayload,
    "source.refreshState": sourceRefreshStatePayload,
    "source.olderPosts": sourceOlderPostsPayload,
    "posts.discovered": postsDiscoveredPayload,
    "userPost.changed": userPostChangedPayload,
    "userPosts.readChanged": userPostsReadChangedPayload,
    "import.progress": importProgressPayload,
} as const

export type NotificationCreatedPayload = z.infer<
    typeof notificationCreatedPayload
>
export type UnreadChangedPayload = z.infer<typeof unreadChangedPayload>
export type RefreshStateView = z.infer<typeof refreshStateView>
export type SourceRefreshStatePayload = z.infer<
    typeof sourceRefreshStatePayload
>
export type SourceOlderPostsPayload = z.infer<typeof sourceOlderPostsPayload>
export type PostsDiscoveredPayload = z.infer<typeof postsDiscoveredPayload>
export type UserPostChangedPayload = z.infer<typeof userPostChangedPayload>
export type UserPostsReadChangedPayload = z.infer<
    typeof userPostsReadChangedPayload
>
export type ImportProgressPayload = z.infer<typeof importProgressPayload>

export type EventPayloads = {
    "notification.created": NotificationCreatedPayload
    "unread.changed": UnreadChangedPayload
    "source.refreshState": SourceRefreshStatePayload
    "source.olderPosts": SourceOlderPostsPayload
    "posts.discovered": PostsDiscoveredPayload
    "userPost.changed": UserPostChangedPayload
    "userPosts.readChanged": UserPostsReadChangedPayload
    "import.progress": ImportProgressPayload
}

export type EventPayloadName = keyof EventPayloads

/** Who may receive an event: one user, or every active subscriber of one Source. */
export type EventAudience = { userId: string } | { rssLink: string }

export function eventAudience<K extends EventPayloadName>(
    name: K,
    payload: EventPayloads[K],
): EventAudience {
    if (name === "source.refreshState")
        return { rssLink: (payload as SourceRefreshStatePayload).rssLink }
    if (name === "source.olderPosts")
        return { rssLink: (payload as SourceOlderPostsPayload).rssLink }
    return { userId: (payload as { userId: string }).userId }
}

/** Validates an incoming payload (for example one read from Redis) against its schema. */
export function parseEventPayload<K extends EventPayloadName>(
    name: K,
    payload: unknown,
): EventPayloads[K] {
    return eventPayloadSchemas[name].parse(payload) as EventPayloads[K]
}
