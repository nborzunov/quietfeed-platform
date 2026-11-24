import type { Page, PageRequest } from "../pagination.js"
import type { Notification } from "./notification.js"

export interface NotificationRepository {
    /**
     * Inserts unless the user already has a notification with the same dedupe key
     * (unique constraints back this up). Returns the stored notification and whether
     * this call created it.
     */
    create(
        notification: Notification,
    ): Promise<{ notification: Notification; created: boolean }>
    findById(
        userId: string,
        notificationId: string,
    ): Promise<Notification | null>
    /** Newest first. */
    listByUser(userId: string, page: PageRequest): Promise<Page<Notification>>
    countUnread(userId: string): Promise<number>
    /** Idempotent; returns null when the user has no such notification. */
    markRead(
        userId: string,
        notificationId: string,
        at: Date,
    ): Promise<Notification | null>
    /**
     * Unread notifications that name this Post (its `new_post` and any burst it
     * was part of). Which of them opening the Post reads is the domain's call:
     * `Notification.isReadByOpeningPost`.
     */
    listUnreadByPost(userId: string, postId: string): Promise<Notification[]>
    /** Returns how many changed. */
    markAllRead(userId: string, at: Date): Promise<number>
}
