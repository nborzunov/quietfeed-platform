import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import {
    InvalidUnsubscribeToken,
    type UnsubscribePurpose,
    type UnsubscribeTarget,
} from "../../domain/notifications/unsubscribeToken.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { Transaction } from "../transaction.js"

export interface UnsubscribeDeps {
    /** Verifies a signed token; throws InvalidUnsubscribeToken when it is not valid. */
    tokens: { verify(token: string): UnsubscribeTarget }
    subscriptions: SubscriptionRepository
    notificationSettings: NotificationSettingsRepository
    sources: SourceRepository
    transaction: Transaction
}

export interface UnsubscribeOutcome {
    purpose: UnsubscribePurpose
    rssLink?: string
    feedTitle?: string
}

/** Describes what a link stops, without changing anything. */
export async function previewUnsubscribe(
    deps: UnsubscribeDeps,
    token: string,
): Promise<UnsubscribeOutcome> {
    const target = await verifiedTarget(deps, token)
    return describe(deps, target)
}

/**
 * Applies a link's single action: unchecks Email for one Subscription, or unchecks
 * Digest Email. Never changes the global Email channel or Notify itself.
 * Idempotent; an already-removed Subscription has nothing left to stop.
 */
export async function applyUnsubscribe(
    deps: UnsubscribeDeps,
    token: string,
): Promise<UnsubscribeOutcome> {
    const target = await verifiedTarget(deps, token)
    await deps.transaction(async () => {
        if (target.purpose === "digest_email") {
            const settings = await deps.notificationSettings.find(target.userId)
            if (!settings || !settings.digest.email) return
            await deps.notificationSettings.save(
                settings.changeDigest({ email: false }),
            )
            return
        }
        const subscription = await deps.subscriptions.find(
            target.userId,
            target.rssLink,
        )
        if (
            !subscription ||
            subscription.removedAt ||
            !subscription.notifyEmail
        )
            return
        const changed = subscription.changeNotify({ email: false }, false)
        await deps.subscriptions.saveNotify(
            target.userId,
            target.rssLink,
            changed.notifyPreference,
        )
    })
    return describe(deps, target)
}

async function verifiedTarget(
    deps: UnsubscribeDeps,
    token: string,
): Promise<UnsubscribeTarget> {
    const target = deps.tokens.verify(token)
    // A link for an erased account is no longer valid.
    if (!(await deps.notificationSettings.find(target.userId)))
        throw new InvalidUnsubscribeToken()
    return target
}

async function describe(
    deps: UnsubscribeDeps,
    target: UnsubscribeTarget,
): Promise<UnsubscribeOutcome> {
    if (target.purpose === "digest_email") return { purpose: target.purpose }
    const source = await deps.sources.findByLink(target.rssLink)
    return {
        purpose: target.purpose,
        rssLink: target.rssLink,
        ...(source?.title ? { feedTitle: source.title } : {}),
    }
}
