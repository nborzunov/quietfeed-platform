import type { NotificationSettings } from "./notificationSettings.js"

/** Stored on the user's row: a user always has settings (defaults until changed). */
export interface NotificationSettingsRepository {
    /** Null only when the user does not exist. */
    find(userId: string): Promise<NotificationSettings | null>
    save(settings: NotificationSettings): Promise<void>
    /** Users with Digests enabled, for the digest tick to check which are due. */
    listDigestEnabled(): Promise<NotificationSettings[]>
}
