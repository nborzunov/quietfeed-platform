import {
    NotificationSettings,
    type DigestScheduleChange,
} from "../../domain/notifications/notificationSettings.js"
import type { NotifyChannels } from "../../domain/subscriptions/notifyChange.js"
import type { NotificationSettingsPatch } from "../../domain/notifications/notificationSettingsRepository.js"
import type { Source, SourceKind } from "../../domain/sources/source.js"
import {
    NotSubscribed,
    type Subscription,
} from "../../domain/subscriptions/subscription.js"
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
    input: { userId: string } & Partial<NotifyChannels>,
    deps: Pick<SettingsDeps, "settings">,
) {
    // Only the given channels, so two tabs changing one each keep both changes.
    return change(input.userId, deps, () => ({
        emailEnabled: input.email,
        pushEnabled: input.push,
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
    push: boolean
}

function describe(
    subscription: Subscription,
    source: Source | null,
): SubscriptionNotifyItem {
    return {
        rssLink: subscription.rssLink,
        feedTitle: source?.title,
        kind: source?.kind,
        imageUrl: source?.imageUrl,
        notify: subscription.notify,
        email: subscription.notifyEmail,
        push: subscription.notifyPush,
    }
}

/** Every active Subscription, Notify-on first, then by title. */
export async function listSubscriptionNotify(
    userId: string,
    deps: Pick<SettingsDeps, "subscriptions">,
): Promise<SubscriptionNotifyItem[]> {
    const rows = await deps.subscriptions.listByUserWithSources(userId)
    const items = rows.map(({ subscription, source }) =>
        describe(subscription, source),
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
        push?: boolean
    },
    deps: SettingsDeps,
): Promise<SubscriptionNotifyItem> {
    let { email, push } = input
    if (input.notify === true && (email === undefined || push === undefined)) {
        const subscription = await deps.subscriptions.find(
            input.userId,
            input.rssLink,
        )
        if (!subscription) throw new NotSubscribed()
        if (!subscription.notify) {
            const settings = await load(input.userId, deps)
            ;({ email, push } = subscription.changeNotify(
                { notify: true, email, push },
                settings.channels,
            ).notifyPreference)
        }
    }
    const saved = await deps.subscriptions.saveNotify(
        input.userId,
        input.rssLink,
        { notify: input.notify, email, push },
    )
    return describe(saved, await deps.sources.findByLink(saved.rssLink))
}

/** Notify off on every Subscription; returns how many active ones changed. */
export function disableAllNotify(
    userId: string,
    deps: Pick<SettingsDeps, "subscriptions">,
): Promise<number> {
    return deps.subscriptions.disableAllNotify(userId)
}
