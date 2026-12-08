import type { SourceLinkResolver } from "../sources/resolveSourceLink.js"
import { SourceNotLoaded } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { Transaction } from "../transaction.js"

export interface SubscribeToSourceInput {
    rawRssLink: string
    userId: string
}

export async function subscribeToSource(
    input: SubscribeToSourceInput,
    deps: {
        sources: SourceRepository
        subscriptions: SubscriptionRepository
        transaction: Transaction
        sourceLinks: SourceLinkResolver
    },
): Promise<Subscription> {
    const rssLink = await deps.sourceLinks.resolve(input.rawRssLink)
    const subscription = new Subscription({
        userId: input.userId,
        rssLink,
    })
    await deps.transaction(async () => {
        const source = await deps.sources.lockForSubscribe(rssLink)
        if (!source?.canSubscribe()) throw new SourceNotLoaded(rssLink)
        // Nothing else is stored: the Source's Posts start in the default state, read.
        await deps.subscriptions.create(subscription)
    })
    return subscription
}
