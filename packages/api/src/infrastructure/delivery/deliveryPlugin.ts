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
    createNotification,
    recordNotification,
    type CreateNotificationInput,
    type NotificationDeps,
    type NotificationRecord,
} from "../../application/notifications/createNotification.js"
import { unsubscribeTokens } from "../../application/notifications/unsubscribeTokens.js"
import { emailLinkBuilder } from "../mail/emailLinks.js"
import { DEFAULT_ATTEMPTS } from "../queue/jobs.js"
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
/** Twice the default 30 s send timeout. */
export const DEFAULT_CLAIM_LEASE_MS = 60_000

export interface DeliveryPluginOptions {
    mailer: EmailSender
    templates: EmailTemplates
    webOrigin: string
    /** Public API origin for the one-click unsubscribe URL; defaults to `webOrigin`. */
    apiOrigin?: string
    sessionSecret: string
    reconcileEveryMs?: number
    /** How long a delivery stays pending before the sweep re-enqueues it. */
    stuckAfterMs?: number
    /**
     * How long a claimed (`sending`) delivery is left to its run: longer than one
     * attempt, that is rendering plus the mailer's send timeout.
     */
    claimLeaseMs?: number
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
            } satisfies NotifyService)

            const claimLeaseMs = options.claimLeaseMs ?? DEFAULT_CLAIM_LEASE_MS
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
                claimLeaseMs,
                now,
            }
            app.jobs.configureQueue("email", { concurrency: EMAIL_CONCURRENCY })
            app.jobs.handle<EmailDeliveryJobData>(
                "email.deliver",
                async (job) => {
                    const outcome = await deliverEmail(deliverDeps, {
                        deliveryId: job.data.deliveryId,
                        attempt: job.attemptsMade + 1,
                        maxAttempts: job.opts.attempts ?? 1,
                    })
                    if (outcome === "failed")
                        log.error(
                            { deliveryId: job.data.deliveryId, jobId: job.id },
                            "email delivery failed without retrying",
                        )
                    return { outcome }
                },
            )

            app.jobs.configureQueue("reconcile", {
                concurrency: 1,
                globalConcurrency: 1,
            })
            app.jobs.handle("delivery.reconcile", () =>
                reconcileDeliveries(
                    {
                        emailDeliveries: repositories.emailDeliveries,
                        emailQueue,
                        log,
                        now,
                        maxAttempts: DEFAULT_ATTEMPTS,
                        claimLeaseMs,
                    },
                    { stuckAfterMs: options.stuckAfterMs },
                ),
            )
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
