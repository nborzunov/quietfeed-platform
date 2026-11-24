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
import type { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { Subscription } from "../../domain/subscriptions/subscription.js"
import { MissingUser } from "../../domain/users/user.js"
import type {
    DeliveryLog,
    EmailDeliveryQueue,
} from "../delivery/deliveryDeps.js"
import {
    bestEffort,
    publishNotificationUnreadCount,
} from "../events/liveEvents.js"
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
    const pending = pendingDelivery(
        { newId, now },
        notification,
        settings,
        subscription,
    )
    if (!pending) return { notification, created, delivery: null }

    const { delivery } = await deps.emailDeliveries.enqueue(pending)
    return { notification, created, delivery }
}

/**
 * The email delivery a newly created notification needs, or null when the
 * user's channels and Email choices don't allow email.
 */
function pendingDelivery(
    created: { newId: () => string; now: Date },
    notification: Notification,
    settings: NotificationSettings,
    subscription: Subscription | null,
): EmailDelivery | null {
    if (!emailAllowed(emailChoiceOf(notification), settings, subscription))
        return null
    return new EmailDelivery({
        id: created.newId(),
        userId: notification.userId,
        target: emailDeliveryTargetOf(notification),
        createdAt: created.now,
    })
}

export type SourceNotificationInput = {
    subscription: Subscription
    target: Exclude<NotificationTarget, { type: "digest" }>
}

/** Stores a crawl's Notifications and pending deliveries inside its transaction. */
export async function recordSourceNotifications(
    deps: NotificationDeps,
    input: readonly SourceNotificationInput[],
): Promise<NotificationRecord[]> {
    if (input.length === 0) return []

    const newId = deps.newId ?? randomUUID
    const now = deps.now()
    const records = await deps.notifications.createMany(
        input.map(
            ({ subscription, target }) =>
                new Notification({
                    id: newId(),
                    userId: subscription.userId,
                    target,
                    createdAt: now,
                }),
        ),
    )
    const users = new Set<string>()
    const duplicateIds: string[] = []
    for (const { notification, created } of records) {
        if (created) users.add(notification.userId)
        else duplicateIds.push(notification.id)
    }
    const settings = new Map(
        (await deps.notificationSettings.listByUserIds([...users])).map(
            (row) => [row.userId, row],
        ),
    )
    const pending: EmailDelivery[] = []
    for (const [index, { notification, created }] of records.entries()) {
        if (!created) continue
        const preference = settings.get(notification.userId)
        if (!preference) throw new MissingUser(notification.userId)
        const delivery = pendingDelivery(
            { newId, now },
            notification,
            preference,
            input[index]!.subscription,
        )
        if (delivery) pending.push(delivery)
    }

    const deliveries = new Map<string, EmailDelivery>()
    const inserted = await deps.emailDeliveries.enqueueMany(pending)
    for (const delivery of [
        ...inserted,
        ...(await deps.emailDeliveries.listByNotificationIds(duplicateIds)),
    ]) {
        if (delivery.target.kind === "notification")
            deliveries.set(delivery.target.notificationId, delivery)
    }
    return records.map((record) => ({
        ...record,
        delivery: deliveries.get(record.notification.id) ?? null,
    }))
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
    await announceNotifications(deps, [record])
}

export async function announceNotifications(
    deps: Pick<
        NotificationDeps,
        "notifications" | "events" | "emailQueue" | "log"
    >,
    records: readonly NotificationRecord[],
): Promise<void> {
    const readers = new Set<string>()
    for (const { notification, created } of records) {
        if (!created) continue
        readers.add(notification.userId)
        await bestEffort(deps.log, "notification events failed", () =>
            deps.events.publish("notification.created", {
                userId: notification.userId,
                notificationId: notification.id,
                type: notification.type,
                createdAt: notification.createdAt.toISOString(),
            }),
        )
    }
    if (readers.size > 0) {
        await bestEffort(
            deps.log,
            "notification unread count lookup failed",
            async () => {
                const counts = await deps.notifications.countUnreadByUsers([
                    ...readers,
                ])
                for (const userId of readers)
                    await bestEffort(
                        deps.log,
                        "notification unread event failed",
                        () =>
                            publishNotificationUnreadCount(
                                deps,
                                userId,
                                counts.get(userId) ?? 0,
                            ),
                    )
            },
        )
    }
    for (const { delivery } of records) {
        if (delivery && !delivery.done) {
            // Durable pending rows let the reconciler recover missed jobs.
            await bestEffort(deps.log, "email enqueue failed", () =>
                deps.emailQueue.enqueue(delivery.id),
            )
        }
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
