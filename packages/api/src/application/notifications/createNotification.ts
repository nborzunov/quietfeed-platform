import { randomUUID } from "node:crypto"
import type { EventBus } from "../../domain/events/eventBus.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { EmailDelivery } from "../../domain/notifications/emailDelivery.js"
import {
    emailAllowed,
    emailChoiceOf,
    emailDeliveryTargetOf,
} from "../../domain/notifications/emailChannel.js"
import type { EmailDeliveryRepository } from "../../domain/notifications/emailDeliveryRepository.js"
import {
    Notification,
    type NotificationTarget,
} from "../../domain/notifications/notification.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { MissingUser } from "../../domain/users/user.js"
import type {
    DeliveryLog,
    EmailDeliveryQueue,
} from "../delivery/deliveryDeps.js"
import type { Transaction } from "../transaction.js"

export interface NotificationDeps {
    notifications: NotificationRepository
    emailDeliveries: EmailDeliveryRepository
    notificationSettings: NotificationSettingsRepository
    subscriptions: SubscriptionRepository
    transaction: Transaction
    events: Pick<EventBus<EventPayloads>, "publish">
    emailQueue: EmailDeliveryQueue
    log: DeliveryLog
    now: () => Date
    newId?: () => string
}

export interface CreateNotificationInput {
    userId: string
    target: NotificationTarget
}

/** What `recordNotification` stored; pass it to `announceNotification` after commit. */
export interface NotificationRecord {
    notification: Notification
    /** False when the user already had this notification (same dedupe key). */
    created: boolean
    /** The email delivery, when the user's channels allowed email at creation. */
    delivery: EmailDelivery | null
}

/**
 * Stores a notification and, when the user's channels allow email, its email
 * delivery. Must run inside a transaction so the two commit together: a
 * notification never exists without the delivery it needs, and the reconciler
 * finds every pending delivery even if the process dies before enqueueing it.
 *
 * Idempotent: a second call with the same target returns the stored row.
 */
export async function recordNotification(
    deps: NotificationDeps,
    input: CreateNotificationInput,
): Promise<NotificationRecord> {
    const newId = deps.newId ?? randomUUID
    const now = deps.now()
    const { notification, created } = await deps.notifications.create(
        new Notification({
            id: newId(),
            userId: input.userId,
            target: input.target,
            createdAt: now,
        }),
    )
    const deliveryTarget = emailDeliveryTargetOf(notification)
    if (!created) {
        return {
            notification,
            created,
            delivery: await deps.emailDeliveries.findByTarget(deliveryTarget),
        }
    }

    const settings = await deps.notificationSettings.find(input.userId)
    if (!settings) throw new MissingUser(input.userId)
    const choice = emailChoiceOf(notification)
    const subscription =
        choice.channel === "source"
            ? await deps.subscriptions.find(input.userId, choice.rssLink)
            : null
    if (!emailAllowed(choice, settings, subscription))
        return { notification, created, delivery: null }

    const { delivery } = await deps.emailDeliveries.enqueue(
        new EmailDelivery({
            id: newId(),
            userId: input.userId,
            target: deliveryTarget,
            createdAt: now,
        }),
    )
    return { notification, created, delivery }
}

/**
 * After-commit effects: live events for a new notification and the email job.
 * Never throws; Redis being down only delays the email until the reconciler.
 */
export async function announceNotification(
    deps: Pick<
        NotificationDeps,
        "notifications" | "events" | "emailQueue" | "log"
    >,
    record: NotificationRecord,
): Promise<void> {
    const { notification } = record
    if (record.created) {
        // Live events are best effort; clients also poll.
        await bestEffort(deps.log, "notification events failed", async () => {
            await deps.events.publish("notification.created", {
                userId: notification.userId,
                notificationId: notification.id,
                type: notification.type,
                createdAt: notification.createdAt.toISOString(),
            })
            await deps.events.publish("unread.changed", {
                userId: notification.userId,
                kind: "notifications",
                unreadCount: await deps.notifications.countUnread(
                    notification.userId,
                ),
            })
        })
    }
    const delivery = record.delivery
    if (delivery && !delivery.done) {
        // A pending delivery that misses its job is re-enqueued by the reconciler.
        await bestEffort(deps.log, "email enqueue failed", () =>
            deps.emailQueue.enqueue(delivery.id),
        )
    }
}

/**
 * Creates a notification once and gets it emailed once when the channels allow.
 *
 * Callers that also write other rows atomically (a Digest and its notification)
 * call `recordNotification` inside their own transaction and `announceNotification`
 * after it commits.
 */
export async function createNotification(
    deps: NotificationDeps,
    input: CreateNotificationInput,
): Promise<NotificationRecord> {
    const record = await deps.transaction(() => recordNotification(deps, input))
    await announceNotification(deps, record)
    return record
}

async function bestEffort(
    log: DeliveryLog,
    message: string,
    work: () => Promise<unknown>,
): Promise<void> {
    try {
        await work()
    } catch (error) {
        log.warn({ err: error }, message)
    }
}
