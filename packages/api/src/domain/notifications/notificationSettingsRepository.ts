import type {
    DigestScheduleChange,
    NotificationSettings,
} from "./notificationSettings.js"

export type NotificationSettingsPatch = Partial<
    Pick<NotificationSettings, "timezone" | "emailEnabled" | "pushEnabled">
> & {
    digest?: DigestScheduleChange
}

/** Stored on the user's row: every user has settings (defaults until changed); none means no user. */
export interface NotificationSettingsRepository {
    /** Null only when the user does not exist. */
    find(userId: string): Promise<NotificationSettings | null>
    listByUserIds(userIds: string[]): Promise<NotificationSettings[]>
    /** Updates only supplied fields. Returns null for an erased user (callers raise `MissingUser`). */
    patch(
        userId: string,
        patch: NotificationSettingsPatch,
    ): Promise<NotificationSettings | null>
    save(settings: NotificationSettings): Promise<void>
    /** Latest period end and settings for each enabled user in one snapshot. */
    listDigestCandidates(): Promise<
        { settings: NotificationSettings; latestPeriodEnd: Date | null }[]
    >
}
