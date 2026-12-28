import type { ChannelChoice } from "../notifications/channelChoice.js"
import type { Notification } from "../notifications/notification.js"
import type { NotificationSettings } from "../notifications/notificationSettings.js"
import type { Subscription } from "../subscriptions/subscription.js"

/** Older news is not worth an interruption: neither we nor a push service keep a push longer. */
export const PUSH_KEEP_MS = 24 * 60 * 60 * 1000

/**
 * Whether a notification may be pushed now. Evaluated when it is created and
 * again at send time, as for Email (`emailAllowed`).
 */
export function pushAllowed(
    choice: ChannelChoice,
    settings: NotificationSettings,
    subscription: Subscription | null,
): boolean {
    if (choice.channel === "digest") return settings.pushesDigests
    if (!subscription || subscription.removedAt) return false
    if (subscription.rssLink !== choice.rssLink) return false
    return subscription.pushesNotifications(settings.pushEnabled)
}

/** How long a push is still worth showing; 0 once it was read or is too old. */
export function pushKeepsFor(notification: Notification, now: Date): number {
    if (notification.read) return 0
    const age = now.getTime() - notification.createdAt.getTime()
    return Math.max(0, PUSH_KEEP_MS - age)
}
