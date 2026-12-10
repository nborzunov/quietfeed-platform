import type { FastifyPluginAsync } from "fastify"
import fp from "fastify-plugin"
import { deliverEmail } from "../../application/delivery/deliverEmail.js"
import type {
    EmailSender,
    EmailTemplates,
} from "../../application/delivery/deliveryDeps.js"
import { reconcileDeliveries } from "../../application/delivery/reconcileDeliveries.js"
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
import type { DeliveryPolicy } from "../../domain/notifications/emailDelivery.js"
import { unsubscribeTokens } from "../../application/notifications/unsubscribeTokens.js"
import { emailLinkBuilder } from "../mail/emailLinks.js"
import { renderEmailLayout } from "../mail/templates/layout.js"
import {
    bullmqEmailDeliveryQueue,
    type EmailDeliveryJobData,
} from "./bullmqEmailQueue.js"

/** Bound notification service for features that create notifications (crawl, digests). */
export interface NotifyService {
    /** Creates a notification once; publishes events and enqueues its email after commit. */
    create(input: CreateNotificationInput): Promise<NotificationRecord>
    /** Stores the notification and its delivery only; call it inside your own transaction. */
    record(input: CreateNotificationInput): Promise<NotificationRecord>
    /** The after-commit effects of `record`: events and the email job. Never throws. */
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

export const RECONCILE_SCHEDULE_ID = "delivery.reconcile"
export const RECONCILE_EVERY_MS = 3 * 60 * 1000
/** Emails one instance sends at once. */
export const EMAIL_CONCURRENCY = 5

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
    onDeliveryFailed?: () => void
}

/**
 * Notification delivery: decorates `app.notify`, runs `email.deliver` jobs and the
 * `delivery.reconcile` sweep. Needs the repositories, events and jobs plugins.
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

            const deliverDeps = {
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
            app.jobs.configureQueue("email", { concurrency: EMAIL_CONCURRENCY })
            app.jobs.handle<EmailDeliveryJobData>(
                "email.deliver",
                async (job) => {
                    const outcome = await deliverEmail(deliverDeps, {
                        deliveryId: job.data.deliveryId,
                        attempt: job.attemptsMade + 1,
                    })
                    if (outcome === "failed") {
                        options.onDeliveryFailed?.()
                        log.error(
                            { deliveryId: job.data.deliveryId, jobId: job.id },
                            "email delivery failed without retrying",
                        )
                    }
                    return { outcome }
                },
            )

            app.jobs.configureQueue("reconcile", {
                concurrency: 1,
                globalConcurrency: 1,
            })
            app.jobs.handle("delivery.reconcile", async () => {
                const { failed, requeued } = await reconcileDeliveries(
                    {
                        emailDeliveries: repositories.emailDeliveries,
                        emailQueue,
                        log,
                        now,
                        policy: options.policy,
                    },
                    { stuckAfterMs: options.stuckAfterMs },
                )
                if (failed > 0) options.onDeliveryFailed?.()
                return { requeued }
            })
            app.jobs.schedule({
                id: RECONCILE_SCHEDULE_ID,
                jobName: "delivery.reconcile",
                every: options.reconcileEveryMs ?? RECONCILE_EVERY_MS,
            })
        },
        {
            name: "delivery",
            dependencies: ["repositories", "events", "jobs"],
        },
    )
}
