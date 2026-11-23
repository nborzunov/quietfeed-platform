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
    /** Marks the unread `new_post` notification for this Post read; returns how many changed (0 or 1). */
    markReadByPost(userId: string, postId: string, at: Date): Promise<number>
    /** Returns how many changed. */
    markAllRead(userId: string, at: Date): Promise<number>
}
