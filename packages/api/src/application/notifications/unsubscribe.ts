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
    const target = deps.tokens.verify(token)
    await verifiedSettings(deps, target.userId)
    return describe(deps, target)
}

/**
 * Applies a link's single action: unchecks Email for one Subscription, or unchecks
 * Digest Email. Never changes the global Email channel or Notify itself.
 * Idempotent; a removed Subscription keeps Email off if it is resubscribed.
 */
export async function applyUnsubscribe(
    deps: UnsubscribeDeps,
    token: string,
): Promise<UnsubscribeOutcome> {
    const target = deps.tokens.verify(token)
    await deps.transaction(async () => {
        const settings = await verifiedSettings(deps, target.userId)
        if (target.purpose === "digest_email") {
            if (settings.digest.email)
                await deps.notificationSettings.patch(target.userId, {
                    digest: { email: false },
                })
            return
        }
        await deps.subscriptions.disableSourceEmail(
            target.userId,
            target.rssLink,
        )
    })
    return describe(deps, target)
}

async function verifiedSettings(deps: UnsubscribeDeps, userId: string) {
    const settings = await deps.notificationSettings.find(userId)
    // A link for an erased account is no longer valid.
    if (!settings) throw new InvalidUnsubscribeToken()
    return settings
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
