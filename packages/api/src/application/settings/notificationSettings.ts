import {
    NotificationSettings,
    type DigestScheduleChange,
} from "../../domain/notifications/notificationSettings.js"
import type { NotificationSettingsPatch } from "../../domain/notifications/notificationSettingsRepository.js"
import type { SourceKind } from "../../domain/sources/source.js"
import { NotSubscribed } from "../../domain/subscriptions/subscription.js"
import { MissingUser } from "../../domain/users/user.js"
import type { SettingsDeps } from "./settingsDeps.js"

/**
 * The user's stored settings. Every user row carries settings (defaults until
 * changed), so none means the account is gone: `MissingUser` (signed out).
 */
async function load(
    userId: string,
    deps: Pick<SettingsDeps, "settings">,
): Promise<NotificationSettings> {
    const settings = await deps.settings.find(userId)
    if (!settings) throw new MissingUser(userId)
    return settings
}

export function getNotificationSettings(
    userId: string,
    deps: Pick<SettingsDeps, "settings">,
) {
    return load(userId, deps)
}

/**
 * Validates a change against the stored settings, then writes only the changed
 * fields. Throws `MissingUser` when the account is gone (also when it is erased
 * between the read and the write).
 */
async function change(
    userId: string,
    deps: Pick<SettingsDeps, "settings">,
    apply: (settings: NotificationSettings) => NotificationSettingsPatch,
): Promise<NotificationSettings> {
    const patch = apply(await load(userId, deps))
    const saved = await deps.settings.patch(userId, patch)
    if (!saved) throw new MissingUser(userId)
    return saved
}

/** Throws `InvalidNotificationSettings` for an unknown time zone. */
export function changeTimezone(
    input: { userId: string; timezone: string },
    deps: Pick<SettingsDeps, "settings">,
) {
    return change(input.userId, deps, (settings) => ({
        timezone: settings.changeTimezone(input.timezone).timezone,
    }))
}

export function changeChannels(
    input: { userId: string; email: boolean },
    deps: Pick<SettingsDeps, "settings">,
) {
    return change(input.userId, deps, (settings) => ({
        emailEnabled: settings.changeChannels({ email: input.email })
            .emailEnabled,
    }))
}

/** Throws `InvalidNotificationSettings` when the resulting schedule is invalid. */
export function changeDigest(
    input: { userId: string; change: DigestScheduleChange },
    deps: Pick<SettingsDeps, "settings">,
) {
    return change(input.userId, deps, (settings) => {
        settings.changeDigest(input.change)
        return { digest: input.change }
    })
}

export interface SubscriptionNotifyItem {
    rssLink: string
    feedTitle?: string
    kind?: SourceKind
    imageUrl?: string
    notify: boolean
    email: boolean
}

async function describe(
    subscriptions: { rssLink: string; notify: boolean; notifyEmail: boolean }[],
    deps: Pick<SettingsDeps, "sources">,
): Promise<SubscriptionNotifyItem[]> {
    const sources = await deps.sources.listByLinks(
        subscriptions.map((subscription) => subscription.rssLink),
    )
    const byLink = new Map(sources.map((source) => [source.rssLink, source]))
    return subscriptions.map((subscription) => {
        const source = byLink.get(subscription.rssLink)
        return {
            rssLink: subscription.rssLink,
            feedTitle: source?.title,
            kind: source?.kind,
            imageUrl: source?.imageUrl,
            notify: subscription.notify,
            email: subscription.notifyEmail,
        }
    })
}

/** Every active Subscription, Notify-on first, then by title. */
export async function listSubscriptionNotify(
    userId: string,
    deps: Pick<SettingsDeps, "subscriptions" | "sources">,
): Promise<SubscriptionNotifyItem[]> {
    const items = await describe(
        await deps.subscriptions.listByUser(userId),
        deps,
    )
    const label = (item: SubscriptionNotifyItem) =>
        item.feedTitle ?? item.rssLink
    return items.sort(
        (a, b) =>
            Number(b.notify) - Number(a.notify) ||
            label(a).localeCompare(label(b), undefined, {
                sensitivity: "base",
            }) ||
            a.rssLink.localeCompare(b.rssLink),
    )
}

export async function changeSubscriptionNotify(
    input: {
        userId: string
        rssLink: string
        notify?: boolean
        email?: boolean
    },
    deps: SettingsDeps,
): Promise<SubscriptionNotifyItem> {
    let email = input.email
    if (input.notify === true && email === undefined) {
        const subscription = await deps.subscriptions.find(
            input.userId,
            input.rssLink,
        )
        if (!subscription) throw new NotSubscribed()
        if (!subscription.notify) {
            const settings = await load(input.userId, deps)
            email = subscription.changeNotify(
                { notify: true },
                settings.emailEnabled,
            ).notifyEmail
        }
    }
    const saved = await deps.subscriptions.saveNotify(
        input.userId,
        input.rssLink,
        { notify: input.notify, email },
    )
    return (await describe([saved], deps))[0]!
}

/** Notify off on every Subscription; returns how many active ones changed. */
export function disableAllNotify(
    userId: string,
    deps: Pick<SettingsDeps, "subscriptions">,
): Promise<number> {
    return deps.subscriptions.disableAllNotify(userId)
}
