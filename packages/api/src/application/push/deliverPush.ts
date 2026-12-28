import { channelChoiceOf } from "../../domain/notifications/channelChoice.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import { pushAllowed, pushKeepsFor } from "../../domain/push/pushChannel.js"
import type { PushDeviceRepository } from "../../domain/push/pushDeviceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type {
    PushJob,
    PushMessages,
    PushOutcome,
    PushSender,
} from "./pushDelivery.js"

export interface DeliverPushDeps {
    notifications: Pick<NotificationRepository, "findById">
    notificationSettings: Pick<NotificationSettingsRepository, "find">
    subscriptions: Pick<SubscriptionRepository, "find">
    pushDevices: Pick<PushDeviceRepository, "find" | "markGone">
    messages: PushMessages
    sender: PushSender
    now: () => Date
}

/**
 * Sends one notification to one browser. The channels, the choice, the browser
 * and the notification are looked up now, so turning Push off, removing the
 * browser or reading the notification stops a push that still waits. A browser
 * its push service no longer knows is marked gone. Throws when a retry may work.
 */
export async function deliverPush(
    deps: DeliverPushDeps,
    { userId, notificationId, deviceId }: PushJob,
): Promise<PushOutcome | "skipped"> {
    const [device, notification, settings] = await Promise.all([
        deps.pushDevices.find(deviceId),
        deps.notifications.findById(userId, notificationId),
        deps.notificationSettings.find(userId),
    ])
    // The browser may have moved to another account since.
    if (device?.userId !== userId || !notification || !settings)
        return "skipped"
    const keepForMs = pushKeepsFor(notification, deps.now())
    if (keepForMs === 0) return "skipped"

    const choice = channelChoiceOf(notification)
    const subscription =
        choice.channel === "source"
            ? await deps.subscriptions.find(userId, choice.rssLink)
            : null
    if (!pushAllowed(choice, settings, subscription)) return "skipped"

    const message = await deps.messages.compose(notification)
    if (!message) return "skipped"
    const outcome = await deps.sender.send(
        device,
        JSON.stringify({ ...message, notificationId }),
        { keepForMs },
    )
    if (outcome === "gone")
        await deps.pushDevices.markGone(userId, deviceId, deps.now())
    return outcome
}
