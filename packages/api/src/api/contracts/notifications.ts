import { z } from "zod"
import { failure, isoDateTime, pageQuery, sourceRef } from "./common.js"
import { digestFrequency } from "./settings.js"

export const notificationType = z.enum([
    "digest",
    "new_post",
    "new_posts_burst",
])

/**
 * An unread count and its place in the user's order of counts: a count with a
 * higher `unreadSequence` is newer, whatever order they arrive in.
 */
const orderedUnreadCount = {
    unreadCount: z.number().int().nonnegative(),
    unreadSequence: z.number().int().nonnegative(),
}

const notificationBase = {
    notificationId: z.string(),
    createdAt: isoDateTime,
    /** Null while unread. */
    readAt: isoDateTime.nullable(),
}

/** One new Post from a Notify Subscription; opens the Post. */
export const newPostNotification = z.object({
    ...notificationBase,
    type: z.literal("new_post"),
    post: z.object({
        postId: z.string(),
        title: z.string().optional(),
        link: z.string(),
        imageUrl: z.string().optional(),
    }),
    source: sourceRef,
})

/** "Source: N new Posts"; opens the Source filtered to unread. Read only by clicking it. */
export const newPostsBurstNotification = z.object({
    ...notificationBase,
    type: z.literal("new_posts_burst"),
    source: sourceRef,
    postCount: z.number().int().min(4),
})

/** Digest ready: its Post count plus the first 3 titles; "+N more" is `postCount - titles.length`. Opens the Digest page. */
export const digestNotification = z.object({
    ...notificationBase,
    type: z.literal("digest"),
    digest: z.object({
        digestId: z.string(),
        frequency: digestFrequency,
        periodStart: isoDateTime,
        periodEnd: isoDateTime,
        postCount: z.number().int().min(1),
        titles: z.array(z.string()).max(3),
    }),
})

export const notificationItem = z.discriminatedUnion("type", [
    newPostNotification,
    newPostsBurstNotification,
    digestNotification,
])

export type NotificationType = z.infer<typeof notificationType>
export type NotificationItem = z.infer<typeof notificationItem>

/** Newest first, keyset-paginated. Kept forever. The unread count comes with the first page only. */
export const listNotificationsContract = {
    method: "GET",
    url: "/notifications",
    schema: {
        querystring: pageQuery,
        response: {
            200: z.object({
                ok: z.literal(true),
                notifications: z.array(notificationItem),
                nextCursor: z.string().nullable(),
                unreadCount: orderedUnreadCount.unreadCount.optional(),
                unreadSequence: orderedUnreadCount.unreadSequence.optional(),
            }),
            400: failure,
            401: failure,
        },
    },
} as const

export const getUnreadNotificationCountContract = {
    method: "GET",
    url: "/notifications/unread-count",
    schema: {
        response: {
            200: z.object({
                ok: z.literal(true),
                ...orderedUnreadCount,
            }),
            401: failure,
        },
    },
} as const

/** Idempotent. 404 `notification-not-found` for a missing or another user's notification. */
export const markNotificationReadContract = {
    method: "POST",
    url: "/notifications/:notificationId/read",
    schema: {
        params: z.object({ notificationId: z.string().min(1) }),
        response: {
            200: z.object({
                ok: z.literal(true),
                notificationId: z.string(),
                readAt: isoDateTime,
                ...orderedUnreadCount,
            }),
            401: failure,
            404: failure,
        },
    },
} as const

/** "Mark all read"; `marked` counts notifications that were unread. */
export const markAllNotificationsReadContract = {
    method: "POST",
    url: "/notifications/read-all",
    schema: {
        response: {
            200: z.object({
                ok: z.literal(true),
                marked: z.number().int().nonnegative(),
                /** Both left out when counting after the marking failed; reload them. */
                unreadCount: orderedUnreadCount.unreadCount.optional(),
                unreadSequence: orderedUnreadCount.unreadSequence.optional(),
            }),
            401: failure,
        },
    },
} as const

/**
 * The reader opened a Post: reads that Post's `new_post` notification (a burst
 * stays unread). Idempotent; `marked` is 0 or 1. Called on every open, whether
 * or not the Post was already read.
 */
export const markPostNotificationReadContract = {
    method: "POST",
    url: "/notifications/read-by-post",
    schema: {
        body: z.object({ postId: z.string().min(1) }),
        response: {
            200: z.object({
                ok: z.literal(true),
                marked: z.number().int().nonnegative(),
                ...orderedUnreadCount,
            }),
            400: failure,
            401: failure,
        },
    },
} as const
