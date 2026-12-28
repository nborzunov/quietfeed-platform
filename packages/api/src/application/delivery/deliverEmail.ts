import type {
    DeliveryPolicy,
    EmailDelivery,
} from "../../domain/notifications/emailDelivery.js"
import {
    channelChoiceOf,
    type ChannelChoice,
} from "../../domain/notifications/channelChoice.js"
import {
    emailAllowed,
    unsubscribeTargetOf,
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
    /** Attempts, send timeout and claim lease (`deliveryPolicy`). */
    policy: DeliveryPolicy
    now: () => Date
}

export interface DeliverEmailInput {
    deliveryId: string
    /** This run's attempt number, starting at 1, of `policy.maxAttempts`. */
    attempt: number
}

export type DeliverEmailOutcome =
    /** No such delivery (for example the account was erased). */
    | "missing"
    /** Another run already finished it or changed it first. */
    | "already-done"
    /** Another run holds the claim; the reconciler returns once its lease ends. */
    | "in-progress"
    | "sent"
    /** The channels or the subject no longer call for an email. */
    | "skipped"
    /** Recorded as failed: no template, attempts used up, or the key window passed. */
    | "failed"

/** What an attempt would send. */
type Prepared =
    | { kind: "email"; email: OutgoingEmail }
    /** The channels or the subject no longer call for an email. */
    | { kind: "skip" }
    | { kind: "no-template"; emailKind: EmailKind }

type Resolved<K extends EmailKind = EmailKind> = {
    kind: K
    subject: EmailSubjects[K]
    choice: ChannelChoice
}

/**
 * Gets one email delivery emailed exactly once, given a mailer that honours the
 * idempotency key (Resend; see the README for mailers without one). The global
 * Email mask and the item's own Email choice are checked now, at send time;
 * neither is ever changed here.
 *
 * The delivery decides what may happen (`EmailDelivery.next`). A run claims it
 * (`sending`) for a lease; another run or sweep leaves a held claim alone. A
 * claim whose lease ran out (its run died, or saving `sent` failed) is taken
 * over and the email re-sent with the same key, which the provider drops as a
 * duplicate within its idempotency window. Any error before `sent` is recorded
 * counts a failed attempt and rethrows so the queue retries with backoff; the
 * last attempt fails the delivery. Every write is a compare-and-set, so no run
 * overwrites another's result.
 */
export async function deliverEmail(
    deps: DeliverEmailDeps,
    input: DeliverEmailInput,
): Promise<DeliverEmailOutcome> {
    try {
        return await attemptDelivery(deps, input)
    } catch (error) {
        if (input.attempt >= deps.policy.maxAttempts)
            await deadLetter(deps, input.deliveryId, error)
        throw error
    }
}

/**
 * The job's last attempt failed before it could claim the delivery (a store
 * read failed): the delivery is failed, unless it `survivesDeadLetter`.
 */
async function deadLetter(
    deps: DeliverEmailDeps,
    deliveryId: string,
    error: unknown,
): Promise<void> {
    try {
        const delivery = await deps.emailDeliveries.findById(deliveryId)
        if (delivery && !delivery.done && !delivery.survivesDeadLetter)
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
    /** Applies one transition; "already-done" when another run changed it first. */
    const settle = async (
        from: EmailDelivery,
        to: EmailDelivery,
        outcome: DeliverEmailOutcome,
    ): Promise<DeliverEmailOutcome> =>
        (await deps.emailDeliveries.transition(from, to))
            ? outcome
            : "already-done"

    const found = await deps.emailDeliveries.findById(input.deliveryId)
    if (!found) return "missing"
    const step = found.next(deps.now(), deps.policy)
    if (step.kind === "done") return "already-done"
    if (step.kind === "fail")
        return settle(
            found,
            found.markFailed(deps.now(), step.reason),
            "failed",
        )
    // "claim" or "held": "held" is advisory (this clock). The store checks the
    // lease with its own clock, so a skewed clock here cannot take over a claim
    // that is still held, nor miss one whose lease ended.
    const claim = found.afterClaim(
        await deps.emailDeliveries.claim(found, deps.policy.claimLeaseMs),
        deps.now(),
    )
    if (claim.kind === "refused") {
        const current = await deps.emailDeliveries.findById(found.id)
        return current?.status === "sending" ? "in-progress" : "already-done"
    }
    if (claim.kind === "fail")
        return settle(
            claim.delivery,
            claim.delivery.markFailed(deps.now(), claim.reason),
            "failed",
        )
    const delivery = claim.delivery

    try {
        const prepared = await prepare(deps, delivery)
        switch (prepared.kind) {
            case "skip":
                return settle(
                    delivery,
                    delivery.markSkipped(deps.now()),
                    "skipped",
                )
            case "no-template":
                return settle(
                    delivery,
                    delivery.markFailed(
                        deps.now(),
                        `No email template for ${prepared.emailKind}`,
                    ),
                    "failed",
                )
            case "email":
                await deps.mailer.sendEmail(prepared.email)
        }
    } catch (error) {
        // Count the failed attempt. The provider may still have accepted the
        // email (a timeout after it was received); the idempotency key makes a
        // retry safe in that case too.
        await deps.emailDeliveries
            .transition(
                delivery,
                delivery.attemptFailed(
                    deps.now(),
                    errorMessage(error),
                    deps.policy,
                    {
                        lastJobAttempt:
                            input.attempt >= deps.policy.maxAttempts,
                    },
                ),
            )
            .catch(() => {
                // Left `sending`: claimed again once its lease ends.
            })
        throw error
    }
    // If this throws the delivery stays `sending`; once the lease ends it is
    // claimed again and re-sent with the same idempotency key.
    return settle(delivery, delivery.markSent(deps.now()), "sent")
}

/** The email to send, or why there is none. */
async function prepare(
    deps: DeliverEmailDeps,
    delivery: EmailDelivery,
): Promise<Prepared> {
    const [user, settings] = await Promise.all([
        deps.users.findById(delivery.userId),
        deps.notificationSettings.find(delivery.userId),
    ])
    if (!user || !settings) return { kind: "skip" }

    const resolved = await resolve(deps, delivery)
    if (!resolved) return { kind: "skip" }

    const subscription =
        resolved.choice.channel === "source"
            ? await deps.subscriptions.find(
                  delivery.userId,
                  resolved.choice.rssLink,
              )
            : null
    if (!emailAllowed(resolved.choice, settings, subscription))
        return { kind: "skip" }

    const template = deps.templates[resolved.kind] as
        { render(input: unknown): Promise<EmailBody | null> } | undefined
    if (!template) return { kind: "no-template", emailKind: resolved.kind }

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
    if (!body) return { kind: "skip" }
    const { html, text } = deps.layout(body, {
        manageNotificationsUrl: links.manageNotificationsUrl,
        privacyUrl: links.appUrl("/privacy"),
        termsUrl: links.appUrl("/terms"),
        unsubscribe: {
            purpose: unsubscribeTarget.purpose,
            url: links.unsubscribeUrl,
        },
    })
    const email: OutgoingEmail = {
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
    return { kind: "email", email }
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
    const choice = channelChoiceOf(notification)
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
