import type { Page, PageRequest } from "../pagination.js"
import type { Notification } from "./notification.js"
import type { UnreadNotificationCount } from "./unreadCount.js"

export interface NotificationRepository {
    /**
     * Inserts unless the user already has a notification with the same dedupe key
     * (unique constraints back this up). Returns the stored notification and whether
     * this call created it.
     */
    create(
        notification: Notification,
    ): Promise<{ notification: Notification; created: boolean }>
    /** Same dedupe behavior as create, with one result per input in input order. */
    createMany(
        notifications: readonly Notification[],
    ): Promise<{ notification: Notification; created: boolean }[]>
    findById(
        userId: string,
        notificationId: string,
    ): Promise<Notification | null>
    /** Newest first. */
    listByUser(userId: string, page: PageRequest): Promise<Page<Notification>>
    /**
     * The count and its sequence number, read as one snapshot. Every change to a
     * user's Notifications raises the number in the same transaction, and
     * changes of one user commit in the order of their numbers.
     */
    countUnread(userId: string): Promise<UnreadNotificationCount>
    /** As `countUnread`, for every one of these users that exists. */
    countUnreadByUsers(
        userIds: string[],
    ): Promise<Map<string, UnreadNotificationCount>>
    /** Idempotent; returns null when the user has no such Notification. */
    markRead(
        userId: string,
        notificationId: string,
        at: Date,
    ): Promise<{ notification: Notification; changed: boolean } | null>
    /** Opening a Post marks its unread single-Post Notification read. */
    markPostRead(userId: string, postId: string, at: Date): Promise<number>
    /** Returns how many changed. */
    markAllRead(userId: string, at: Date): Promise<number>
}
