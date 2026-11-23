import type { Subscription } from "../subscriptions/subscription.js"
import type { EmailDeliveryTarget } from "./emailDelivery.js"
import type { Notification } from "./notification.js"
import type { NotificationSettings } from "./notificationSettings.js"
import type { UnsubscribeTarget } from "./unsubscribeToken.js"

/**
 * Which saved Email choice governs an email: the Digest Email choice, or the
 * Email choice of the Subscription that produced a new-Post notification.
 * The global Email channel masks both.
 */
export type EmailChoice =
    { channel: "digest" } | { channel: "source"; rssLink: string }

export function emailChoiceOf(notification: Notification): EmailChoice {
    const target = notification.target
    if (target.type === "digest") return { channel: "digest" }
    return { channel: "source", rssLink: target.rssLink }
}

/**
 * Whether an email may be sent now. Evaluated when a notification is created and
 * again at send time, so turning global Email off (or unchecking an item) stops
 * pending emails without changing any saved choice.
 */
export function emailAllowed(
    choice: EmailChoice,
    settings: NotificationSettings,
    subscription: Subscription | null,
): boolean {
    if (choice.channel === "digest") return settings.emailsDigests
    if (!subscription || subscription.removedAt) return false
    if (subscription.rssLink !== choice.rssLink) return false
    return subscription.emailsNotifications(settings.emailEnabled)
}

/** One email per notification, except Digest notifications, whose email belongs to the Digest. */
export function emailDeliveryTargetOf(
    notification: Notification,
): EmailDeliveryTarget {
    const target = notification.target
    if (target.type === "digest")
        return { kind: "digest", digestId: target.digestId }
    return { kind: "notification", notificationId: notification.id }
}

/** The single action an email's unsubscribe link performs. Never the global channel. */
export function unsubscribeTargetOf(
    userId: string,
    choice: EmailChoice,
): UnsubscribeTarget {
    if (choice.channel === "digest") return { purpose: "digest_email", userId }
    return { purpose: "source_email", userId, rssLink: choice.rssLink }
}
