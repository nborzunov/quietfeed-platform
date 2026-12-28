import type { ChannelChoice } from "./channelChoice.js"
import type { Subscription } from "../subscriptions/subscription.js"
import type { EmailDeliveryTarget } from "./emailDelivery.js"
import type { Notification } from "./notification.js"
import type { NotificationSettings } from "./notificationSettings.js"
import type { UnsubscribeTarget } from "./unsubscribeToken.js"

/**
 * Whether an email may be sent now. Evaluated when a notification is created and
 * again at send time, so turning global Email off (or unchecking an item) stops
 * pending emails without changing any saved choice.
 */
export function emailAllowed(
    choice: ChannelChoice,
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
    choice: ChannelChoice,
): UnsubscribeTarget {
    if (choice.channel === "digest") return { purpose: "digest_email", userId }
    return { purpose: "source_email", userId, rssLink: choice.rssLink }
}
