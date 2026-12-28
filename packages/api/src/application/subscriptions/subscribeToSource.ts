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

export interface SubscribeDeps {
    sources: SourceRepository
    subscriptions: SubscriptionRepository
    transaction: Transaction
    sourceLinks: SourceLinkResolver
    /** Starts loading older Posts on a Source's first Subscription. */
    olderPosts: OlderPostsHook
    /** The clock the Subscription is stamped with; the system clock by default. */
    now?: () => Date
}

export async function subscribeToSource(
    input: SubscribeToSourceInput,
    deps: SubscribeDeps,
    /** Stored with the Subscription, or not at all. */
    alsoStore?: (subscription: Subscription) => Promise<void>,
): Promise<Subscription> {
    const rssLink = await deps.sourceLinks.resolve(input.rawRssLink)
    const now = deps.now?.() ?? new Date()
    const subscription = new Subscription({
        userId: input.userId,
        rssLink,
        subscribedAt: deps.now?.(),
    })
    const { history, quiet } = await deps.transaction(async () => {
        const source = await deps.sources.lockForSubscribe(rssLink)
        if (!source?.canSubscribe()) throw new SourceNotLoaded(rssLink)
        // Before the Subscription is stored, so it can tell a first one.
        const history = await deps.olderPosts.record(rssLink)
        // Nothing else is stored: the Source's Posts start in the default state, read.
        await deps.subscriptions.create(subscription)
        await alsoStore?.(subscription)
        return { history, quiet: source.refresh.dueForReader(now) }
    })
    // Nobody may have come for a while, so its next check may be a day away.
    // After commit: readers subscribing together share the Source's lock, and
    // would each wait for the others to let them change it.
    // The reader is subscribed by now: without this the Source is only checked
    // at its old time, which is no reason to answer with an error.
    if (quiet) await deps.sources.bringForward([rssLink], now).catch(() => {})
    if (history) await deps.olderPosts.announce(history)
    return subscription
}
