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
    OutgoingEmail,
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
    /** Another run already finished it, holds the claim, or changed it first. */
    | "already-done"
    | "sent"
    /** The channels or the subject no longer call for an email. */
    | "skipped"
    /** Recorded as failed: no template for this kind, or its attempts are used up. */
    | "failed"

type Resolved<K extends EmailKind = EmailKind> = {
    kind: K
    subject: EmailSubjects[K]
    choice: EmailChoice
}

/**
 * Gets one email delivery emailed exactly once (given a mailer that honours the
 * idempotency key; see the README). The global Email mask and the item's own
 * Email choice are checked now, at send time; neither is ever changed here.
 *
 * A run first claims the delivery (`sending`, counting the attempt), so two runs
 * never work on it at once. A delivery still `sending` from a run that died, or
 * whose `sent` could not be saved, is claimed again and re-sent with the same
 * idempotency key, which the provider drops as a duplicate. An error before the
 * email reaches the provider returns it to pending and rethrows so the queue
 * retries with backoff. The row's attempts are the retry budget: an error on the
 * job's or the row's last attempt marks it failed (the dead-letter state). Every
 * write is a compare-and-set, so no run overwrites another's result.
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
            await deps.emailDeliveries.transition(
                delivery,
                delivery.markFailed(deps.now(), errorMessage(error)),
            )
    } catch {
        // The store is unreachable; the reconciler fails the delivery once its
        // attempts are used up or it sees the dead-lettered job.
    }
}

async function attemptDelivery(
    deps: DeliverEmailDeps,
    input: DeliverEmailInput,
): Promise<DeliverEmailOutcome> {
    const found = await deps.emailDeliveries.findById(input.deliveryId)
    if (!found) return "missing"
    if (found.done) return "already-done"
    if (found.usedUp(input.maxAttempts)) {
        const failed = await deps.emailDeliveries.transition(
            found,
            found.markFailed(
                deps.now(),
                `Used up its ${input.maxAttempts} attempts`,
            ),
        )
        return failed ? "failed" : "already-done"
    }
    const delivery = found.markSending(deps.now())
    if (!(await deps.emailDeliveries.transition(found, delivery)))
        return "already-done"

    try {
        const email = await prepare(deps, delivery)
        if (email === "skip") {
            const skipped = await deps.emailDeliveries.transition(
                delivery,
                delivery.markSkipped(deps.now()),
            )
            return skipped ? "skipped" : "already-done"
        }
        if ("missingTemplate" in email) {
            const failed = await deps.emailDeliveries.transition(
                delivery,
                delivery.markFailed(
                    deps.now(),
                    `No email template for ${email.missingTemplate}`,
                ),
            )
            return failed ? "failed" : "already-done"
        }
        await deps.mailer.sendEmail(email)
    } catch (error) {
        // Not sent: retry later, or dead-letter on the last attempt.
        const last =
            input.attempt >= input.maxAttempts ||
            delivery.usedUp(input.maxAttempts)
        const message = errorMessage(error)
        await deps.emailDeliveries
            .transition(
                delivery,
                last
                    ? delivery.markFailed(deps.now(), message)
                    : delivery.markRetrying(deps.now(), message),
            )
            .catch(() => {
                // Left `sending`: the next run claims it again.
            })
        throw error
    }
    // If this throws the delivery stays `sending` and the retry re-sends it with
    // the same idempotency key.
    const recorded = await deps.emailDeliveries.transition(
        delivery,
        delivery.markSent(deps.now()),
    )
    return recorded ? "sent" : "already-done"
}

/** The email to send, or why there is none. */
async function prepare(
    deps: DeliverEmailDeps,
    delivery: EmailDelivery,
): Promise<OutgoingEmail | "skip" | { missingTemplate: EmailKind }> {
    const [user, settings] = await Promise.all([
        deps.users.findById(delivery.userId),
        deps.notificationSettings.find(delivery.userId),
    ])
    if (!user || !settings) return "skip"

    const resolved = await resolve(deps, delivery)
    if (!resolved) return "skip"

    const subscription =
        resolved.choice.channel === "source"
            ? await deps.subscriptions.find(
                  delivery.userId,
                  resolved.choice.rssLink,
              )
            : null
    if (!emailAllowed(resolved.choice, settings, subscription)) return "skip"

    const template = deps.templates[resolved.kind] as
        { render(input: unknown): Promise<EmailBody | null> } | undefined
    if (!template) return { missingTemplate: resolved.kind }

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
    if (!body) return "skip"
    const { html, text } = deps.layout(body, {
        manageNotificationsUrl: links.manageNotificationsUrl,
        unsubscribe: {
            purpose: unsubscribeTarget.purpose,
            url: links.unsubscribeUrl,
        },
    })
    return {
        to: user.email,
        subject: body.subject,
        html,
        text,
        headers: {
            "List-Unsubscribe": `<${links.oneClickUnsubscribeUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
        idempotencyKey: `email-delivery/${delivery.id}`,
    }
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
    const about = notification.target
    switch (about.type) {
        case "new_post":
            return {
                kind: "new_post",
                subject: { notification, target: about },
                choice,
            }
        case "new_posts_burst":
            return {
                kind: "new_posts_burst",
                subject: { notification, target: about },
                choice,
            }
        case "digest":
            // A Digest is emailed through its own delivery target, not its notification.
            return null
    }
}
