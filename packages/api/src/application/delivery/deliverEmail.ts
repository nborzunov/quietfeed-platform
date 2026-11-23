import type { EmailDelivery } from "../../domain/notifications/emailDelivery.js"
import {
    emailAllowed,
    emailChoiceOf,
    unsubscribeTargetOf,
    type EmailChoice,
} from "../../domain/notifications/emailChannel.js"
import type { EmailDeliveryRepository } from "../../domain/notifications/emailDeliveryRepository.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { UnsubscribeTarget } from "../../domain/notifications/unsubscribeToken.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserRepository } from "../../domain/users/userRepository.js"
import type {
    EmailBody,
    EmailKind,
    EmailLayout,
    EmailLinks,
    EmailRecipient,
    EmailSender,
    EmailSubjects,
    EmailTemplates,
} from "./deliveryDeps.js"

export interface EmailLinkBuilder {
    appUrl(path: string): string
    manageNotificationsUrl: string
    /** Signs the target and returns the confirmation page and one-click URLs. */
    unsubscribe(target: UnsubscribeTarget): {
        pageUrl: string
        oneClickUrl: string
    }
}

export interface DeliverEmailDeps {
    emailDeliveries: EmailDeliveryRepository
    notifications: NotificationRepository
    notificationSettings: NotificationSettingsRepository
    subscriptions: SubscriptionRepository
    users: UserRepository
    mailer: EmailSender
    templates: EmailTemplates
    layout: EmailLayout
    links: EmailLinkBuilder
    now: () => Date
}

export interface DeliverEmailInput {
    deliveryId: string
    /** This run's attempt number, starting at 1. */
    attempt: number
    maxAttempts: number
}

export type DeliverEmailOutcome =
    /** No such delivery (for example the account was erased). */
    | "missing"
    /** An earlier run already finished it. */
    | "already-done"
    | "sent"
    /** The channels or the subject no longer call for an email. */
    | "skipped"
    /** No template for this kind; recorded as failed without retrying. */
    | "failed"

type Resolved<K extends EmailKind = EmailKind> = {
    kind: K
    subject: EmailSubjects[K]
    choice: EmailChoice
}

/**
 * Sends one email delivery at most once. The global Email mask and the item's
 * own Email choice are checked now, at send time; neither is ever changed here.
 *
 * A send failure is recorded and rethrown so the queue retries with backoff; the
 * last attempt marks the delivery failed (the dead-letter state).
 */
export async function deliverEmail(
    deps: DeliverEmailDeps,
    input: DeliverEmailInput,
): Promise<DeliverEmailOutcome> {
    const delivery = await deps.emailDeliveries.findById(input.deliveryId)
    if (!delivery) return "missing"
    if (delivery.done) return "already-done"

    const skip = async () => {
        await deps.emailDeliveries.save(delivery.markSkipped(deps.now()))
        return "skipped" as const
    }

    const [user, settings] = await Promise.all([
        deps.users.findById(delivery.userId),
        deps.notificationSettings.find(delivery.userId),
    ])
    if (!user || !settings) return skip()

    const resolved = await resolve(deps, delivery)
    if (!resolved) return skip()

    const subscription =
        resolved.choice.channel === "source"
            ? await deps.subscriptions.find(
                  delivery.userId,
                  resolved.choice.rssLink,
              )
            : null
    if (!emailAllowed(resolved.choice, settings, subscription)) return skip()

    const template = deps.templates[resolved.kind] as
        { render(input: unknown): Promise<EmailBody | null> } | undefined
    if (!template) {
        await deps.emailDeliveries.save(
            delivery.markFailed(
                deps.now(),
                `No email template for ${resolved.kind}`,
            ),
        )
        return "failed"
    }

    const unsubscribeTarget = unsubscribeTargetOf(
        delivery.userId,
        resolved.choice,
    )
    const unsubscribe = deps.links.unsubscribe(unsubscribeTarget)
    const links: EmailLinks = {
        appUrl: (path) => deps.links.appUrl(path),
        manageNotificationsUrl: deps.links.manageNotificationsUrl,
        unsubscribeUrl: unsubscribe.pageUrl,
        oneClickUnsubscribeUrl: unsubscribe.oneClickUrl,
    }
    const recipient: EmailRecipient = {
        userId: user.id,
        email: user.email,
        timezone: settings.effectiveTimezone,
    }

    const attempted = delivery.recordAttempt(deps.now())
    try {
        const body = await template.render({
            kind: resolved.kind,
            subject: resolved.subject,
            recipient,
            links,
            now: deps.now(),
        })
        if (!body) {
            await deps.emailDeliveries.save(attempted.markSkipped(deps.now()))
            return "skipped"
        }
        const { html, text } = deps.layout(body, {
            manageNotificationsUrl: links.manageNotificationsUrl,
            unsubscribe: {
                purpose: unsubscribeTarget.purpose,
                url: links.unsubscribeUrl,
            },
        })
        await deps.mailer.sendEmail({
            to: user.email,
            subject: body.subject,
            html,
            text,
            headers: {
                "List-Unsubscribe": `<${links.oneClickUnsubscribeUrl}>`,
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
            idempotencyKey: `email-delivery/${delivery.id}`,
        })
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        await deps.emailDeliveries.save(
            input.attempt >= input.maxAttempts
                ? attempted.markFailed(deps.now(), message)
                : attempted.markRetrying(deps.now(), message),
        )
        throw error
    }
    await deps.emailDeliveries.save(attempted.markSent(deps.now()))
    return "sent"
}

async function resolve(
    deps: DeliverEmailDeps,
    delivery: EmailDelivery,
): Promise<Resolved | null> {
    const target = delivery.target
    if (target.kind === "digest")
        return {
            kind: "digest",
            subject: { digestId: target.digestId },
            choice: { channel: "digest" },
        }
    const notification = await deps.notifications.findById(
        delivery.userId,
        target.notificationId,
    )
    if (!notification) return null
    const choice = emailChoiceOf(notification)
    const t = notification.target
    if (t.type === "new_post")
        return {
            kind: "new_post",
            subject: { notification, target: t },
            choice,
        }
    if (t.type === "new_posts_burst")
        return {
            kind: "new_posts_burst",
            subject: { notification, target: t },
            choice,
        }
    // A Digest is emailed through its own delivery target, not its notification.
    return null
}
