import {
    NotificationSettings,
    isTimeZone,
    type DigestScheduleChange,
} from "../../domain/notifications/notificationSettings.js"
import { NotSubscribed } from "../../domain/subscriptions/subscription.js"
import type { SettingsDeps } from "./settingsDeps.js"

export class InvalidTimezone extends Error {
    constructor() {
        super("Choose a valid time zone")
    }
}

/** A user always has settings: defaults until something is saved. */
async function load(
    userId: string,
    deps: Pick<SettingsDeps, "settings">,
): Promise<NotificationSettings> {
    return (
        (await deps.settings.find(userId)) ??
        NotificationSettings.defaults(userId)
    )
}

export function getNotificationSettings(
    userId: string,
    deps: Pick<SettingsDeps, "settings">,
) {
    return load(userId, deps)
}

export async function changeTimezone(
    input: { userId: string; timezone: string },
    deps: Pick<SettingsDeps, "settings">,
) {
    if (!isTimeZone(input.timezone)) throw new InvalidTimezone()
    const next = (await load(input.userId, deps)).changeTimezone(input.timezone)
    await deps.settings.save(next)
    return next
}

export async function changeChannels(
    input: { userId: string; email: boolean },
    deps: Pick<SettingsDeps, "settings">,
) {
    const next = (await load(input.userId, deps)).changeChannels({
        email: input.email,
    })
    await deps.settings.save(next)
    return next
}

export async function changeDigest(
    input: { userId: string; change: DigestScheduleChange },
    deps: Pick<SettingsDeps, "settings">,
) {
    const next = (await load(input.userId, deps)).changeDigest(input.change)
    await deps.settings.save(next)
    return next
}

export interface SubscriptionNotifyItem {
    rssLink: string
    feedTitle?: string
    kind?: "video" | "podcast" | "posts"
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
    const subscription = await deps.subscriptions.find(
        input.userId,
        input.rssLink,
    )
    if (!subscription) throw new NotSubscribed()
    const settings = await load(input.userId, deps)
    const next = subscription.changeNotify(
        { notify: input.notify, email: input.email },
        settings.emailEnabled,
    )
    const saved = await deps.subscriptions.saveNotify(
        input.userId,
        input.rssLink,
        next.notifyPreference,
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
