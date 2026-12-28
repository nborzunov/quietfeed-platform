import type { FastifyPluginAsync } from "fastify"
import fp from "fastify-plugin"
import type { DeliverEmailDeps } from "../../application/delivery/deliverEmail.js"
import type {
    EmailSender,
    EmailTemplates,
} from "../../application/delivery/deliveryDeps.js"
import {
    announceNotification,
    announceNotifications,
    createNotification,
    recordNotification,
    recordSourceNotifications,
    type SourceNotificationInput,
    type CreateNotificationInput,
    type NotificationDeps,
    type NotificationRecord,
} from "../../application/notifications/createNotification.js"
import type {
    PushMessages,
    PushSender,
} from "../../application/push/pushDelivery.js"
import type { DeliveryPolicy } from "../../domain/notifications/emailDelivery.js"
import { unsubscribeTokens } from "../../application/notifications/unsubscribeTokens.js"
import { emailLinkBuilder } from "../mail/emailLinks.js"
import { renderEmailLayout } from "../mail/templates/layout.js"
import { bullmqEmailDeliveryQueue } from "./bullmqEmailQueue.js"
import { registerDeliveryJobs } from "./deliveryJobs.js"
import { bullmqPushQueue, registerPushJobs } from "../push/pushJobs.js"

/** Bound notification service for features that create notifications (crawl, digests). */
export interface NotifyService {
    /** Creates a notification once; publishes events and enqueues its email and pushes after commit. */
    create(input: CreateNotificationInput): Promise<NotificationRecord>
    /** Stores the notification and its delivery only; call it inside your own transaction. */
    record(input: CreateNotificationInput): Promise<NotificationRecord>
    /** The after-commit effects of `record`: events, the email job and the push jobs. Never throws. */
    announce(record: NotificationRecord): Promise<void>
    recordSourceNotifications(
        input: readonly SourceNotificationInput[],
    ): Promise<NotificationRecord[]>
    announceNotifications(records: readonly NotificationRecord[]): Promise<void>
}

declare module "fastify" {
    interface FastifyInstance {
        notify: NotifyService
    }
}

export interface DeliveryPluginOptions {
    mailer: EmailSender
    templates: EmailTemplates
    webOrigin: string
    /** Public API origin for the one-click unsubscribe URL; defaults to `${webOrigin}/api`. */
    apiOrigin?: string
    sessionSecret: string
    reconcileEveryMs?: number
    /** How long a delivery stays pending before the sweep re-enqueues it. */
    stuckAfterMs?: number
    /** Attempts, send timeout and claim lease (`deliveryPolicy`); the mailer uses the same. */
    policy: DeliveryPolicy
    /** Left out without VAPID keys: nothing is pushed or queued. */
    push?: { messages: PushMessages; sender: PushSender }
    onDeliveryFailed?: () => void
}

/**
 * Notification delivery: decorates `app.notify`, runs `email.deliver` and
 * `push.deliver` jobs and the `delivery.reconcile` sweep. Needs the repositories, events and jobs plugins.
 */
export function deliveryPlugin(
    options: DeliveryPluginOptions,
): FastifyPluginAsync {
    return fp(
        async (app) => {
            const now = () => new Date()
            const log = app.log.child({ component: "delivery" })
            const emailQueue = bullmqEmailDeliveryQueue(app.jobs)
            const tokens = unsubscribeTokens(options.sessionSecret)
            const repositories = app.repositories

            const notificationDeps: NotificationDeps = {
                notifications: repositories.notifications,
                emailDeliveries: repositories.emailDeliveries,
                notificationSettings: repositories.notificationSettings,
                subscriptions: repositories.subscriptions,
                transaction: app.transaction,
                events: app.events,
                emailQueue,
                pushDevices: repositories.pushDevices,
                pushQueue: options.push
                    ? bullmqPushQueue(app.jobs)
                    : { async enqueue() {} },
                log,
                now,
            }
            app.decorate("notify", {
                create: (input) => createNotification(notificationDeps, input),
                record: (input) => recordNotification(notificationDeps, input),
                announce: (record) =>
                    announceNotification(notificationDeps, record),
                recordSourceNotifications: (input) =>
                    recordSourceNotifications(notificationDeps, input),
                announceNotifications: (records) =>
                    announceNotifications(notificationDeps, records),
            } satisfies NotifyService)

            const deliverDeps: DeliverEmailDeps = {
                emailDeliveries: repositories.emailDeliveries,
                notifications: repositories.notifications,
                notificationSettings: repositories.notificationSettings,
                subscriptions: repositories.subscriptions,
                users: repositories.users,
                mailer: options.mailer,
                templates: options.templates,
                layout: renderEmailLayout,
                links: emailLinkBuilder({
                    webOrigin: options.webOrigin,
                    apiOrigin: options.apiOrigin,
                    sign: tokens.sign,
                    now,
                }),
                policy: options.policy,
                now,
            }
            if (options.push)
                registerPushJobs(app.jobs, {
                    ...options.push,
                    notifications: repositories.notifications,
                    notificationSettings: repositories.notificationSettings,
                    subscriptions: repositories.subscriptions,
                    pushDevices: repositories.pushDevices,
                    now,
                })
            registerDeliveryJobs(
                app.jobs,
                {
                    ...deliverDeps,
                    emailQueue,
                    log,
                },
                {
                    reconcileEveryMs: options.reconcileEveryMs,
                    stuckAfterMs: options.stuckAfterMs,
                    onDeliveryFailed: options.onDeliveryFailed,
                },
            )
        },
        {
            name: "delivery",
            dependencies: ["repositories", "events", "jobs"],
        },
    )
}
