import type { SourceLinkResolver } from "../sources/resolveSourceLink.js"
import { SourceNotLoaded } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { readStateOnSubscribe } from "../../domain/userPosts/postDistribution.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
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
        userPosts: UserPostRepository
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
        await deps.subscriptions.create(subscription)
        await deps.userPosts.seedFromSource(
            subscription.userId,
            rssLink,
            readStateOnSubscribe,
        )
    })
    return subscription
}
