import type { EventBus } from "../../domain/events/eventBus.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

export type LiveEvents = Pick<EventBus<EventPayloads>, "publish">

/** Where failed live events are reported. */
export interface LiveEventLog {
    warn(details: object, message: string): void
}

/**
 * Live events are best effort: clients refetch on reconnect and poll while the
 * stream is down. Runs `work`, logs a failure (when a log is wired) and never throws.
 */
export async function bestEffort(
    log: LiveEventLog | undefined,
    message: string,
    work: () => Promise<unknown>,
    details: object = {},
): Promise<void> {
    try {
        await work()
    } catch (error) {
        log?.warn({ ...details, err: error }, message)
    }
}

/** Publishes each reader's total and count for one Source from one batched read. */
export async function publishPostUnreadCounts(
    deps: {
        events: LiveEvents
        userPosts: Pick<UserPostRepository, "unreadByUsersForSource">
        log?: LiveEventLog
    },
    userIds: string[],
    rssLink: string,
): Promise<void> {
    await bestEffort(
        deps.log,
        "Post unread count lookup failed",
        async () => {
            const counts = await deps.userPosts.unreadByUsersForSource(
                userIds,
                rssLink,
            )
            for (const userId of userIds) {
                const count = counts.get(userId)
                await bestEffort(
                    deps.log,
                    "Post unread event failed",
                    () =>
                        deps.events.publish("unread.changed", {
                            userId,
                            kind: "posts",
                            unreadTotal: count?.total ?? 0,
                            sources: [
                                { rssLink, unreadCount: count?.source ?? 0 },
                            ],
                        }),
                    { userId, rssLink },
                )
            }
        },
        { rssLink },
    )
}

/** `unread.changed` (kind notifications); counts unless the caller already knows. */
export async function publishNotificationUnreadCount(
    deps: {
        events: LiveEvents
        notifications: Pick<NotificationRepository, "countUnread">
    },
    userId: string,
    unreadCount?: number,
): Promise<void> {
    await deps.events.publish("unread.changed", {
        userId,
        kind: "notifications",
        unreadCount:
            unreadCount ?? (await deps.notifications.countUnread(userId)),
    })
}
