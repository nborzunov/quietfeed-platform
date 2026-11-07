import { canonicalizeRssLink } from "../../domain/sources/canonicalizeRssLink.js"
import type { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"

export interface UnsubscribeFromSourceInput {
    userId: string
    rawRssLink: string
}

export async function unsubscribeFromSource(
    input: UnsubscribeFromSourceInput,
    deps: {
        subscriptions: SubscriptionRepository
    },
): Promise<Subscription> {
    const rssLink = await canonicalizeRssLink(input.rawRssLink)
    return deps.subscriptions.delete(input.userId, rssLink)
}
