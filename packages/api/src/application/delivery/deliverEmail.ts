import {
    SEND_OUTCOME_UNKNOWN,
    type EmailDelivery,
} from "../../domain/notifications/emailDelivery.js"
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
    /** An earlier or concurrent run already finished or claimed it. */
    | "already-done"
    | "sent"
    /** The channels or the subject no longer call for an email. */
    | "skipped"
    /**
     * Recorded as failed without retrying: no template for this kind, or an
     * earlier attempt was cut off mid-send (it may have been sent).
     */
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
 * Right before sending, the delivery is claimed (`sending`). A run that finds it
 * still `sending` cannot know whether the email went out, so it fails the
 * delivery instead of sending again. A provider refusal returns it to pending and
 * rethrows so the queue retries with backoff. Any error on the last attempt marks
 * the delivery failed (the dead-letter state).
 */
export async function deliverEmail(
    deps: DeliverEmailDeps,
    input: DeliverEmailInput,
): Promise<DeliverEmailOutcome> {
    try {
        return await attemptDelivery(deps, input)
    } catch (error) {
        if (input.attempt >= input.maxAttempts)
            await deadLetter(deps, input.deliveryId, error)
        throw error
    }
}

async function deadLetter(
    deps: DeliverEmailDeps,
    deliveryId: string,
    error: unknown,
): Promise<void> {
    try {
        const delivery = await deps.emailDeliveries.findById(deliveryId)
        if (delivery && !delivery.done)
            await deps.emailDeliveries.save(
                delivery.markFailed(deps.now(), errorMessage(error)),
            )
    } catch {
        // The store is unreachable; the reconciler fails the delivery once it
        // sees the dead-lettered job.
    }
}

async function attemptDelivery(
    deps: DeliverEmailDeps,
    input: DeliverEmailInput,
): Promise<DeliverEmailOutcome> {
    const delivery = await deps.emailDeliveries.findById(input.deliveryId)
    if (!delivery) return "missing"
    if (delivery.done) return "already-done"
    if (delivery.sendOutcomeUnknown) {
        await deps.emailDeliveries.save(
            delivery.markFailed(deps.now(), SEND_OUTCOME_UNKNOWN),
        )
        return "failed"
    }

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

    const body = await template.render({
        kind: resolved.kind,
        subject: resolved.subject,
        recipient,
        links,
        now: deps.now(),
    })
    if (!body) return skip()
    const { html, text } = deps.layout(body, {
        manageNotificationsUrl: links.manageNotificationsUrl,
        unsubscribe: {
            purpose: unsubscribeTarget.purpose,
            url: links.unsubscribeUrl,
        },
    })

    const sending = delivery.markSending(deps.now())
    if (!(await deps.emailDeliveries.claim(sending))) return "already-done"
    try {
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
        await deps.emailDeliveries.save(
            sending.markRetrying(deps.now(), errorMessage(error)),
        )
        throw error
    }
    await deps.emailDeliveries.save(sending.markSent(deps.now()))
    return "sent"
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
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
