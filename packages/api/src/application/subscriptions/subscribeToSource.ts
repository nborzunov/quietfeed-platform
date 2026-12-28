import type { SourceLinkResolver } from "../sources/resolveSourceLink.js"
import { SourceNotLoaded } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { Transaction } from "../transaction.js"
import type { OlderPostsHook } from "../sources/olderPosts.js"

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
        /** Starts loading older Posts on a Source's first Subscription. */
        olderPosts: OlderPostsHook
        /** The clock the Subscription is stamped with; the system clock by default. */
        now?: () => Date
    },
): Promise<Subscription> {
    const rssLink = await deps.sourceLinks.resolve(input.rawRssLink)
    const subscription = new Subscription({
        userId: input.userId,
        rssLink,
        subscribedAt: deps.now?.(),
    })
    const history = await deps.transaction(async () => {
        const source = await deps.sources.lockForSubscribe(rssLink)
        if (!source?.canSubscribe()) throw new SourceNotLoaded(rssLink)
        // Before the Subscription is stored, so it can tell a first one.
        const history = await deps.olderPosts.record(rssLink)
        // Nothing else is stored: the Source's Posts start in the default state, read.
        await deps.subscriptions.create(subscription)
        // Nobody may have come for a while, so its next check may be a day away.
        const now = deps.now?.() ?? new Date()
        if (source.refresh.dueForReader(now))
            await deps.sources.bringForward([rssLink], now)
        return history
    })
    if (history) await deps.olderPosts.announce(history)
    return subscription
}
