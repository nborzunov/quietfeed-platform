import type { PostRepository } from "../../domain/posts/postRepository.js"
import { canonicalizeRssLink } from "../../domain/sources/canonicalizeRssLink.js"
import { SourceNotLoaded } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import { addUserPosts } from "../userPosts/addUserPosts.js"

export class AlreadySubscribed extends Error {
    constructor() {
        super("You are already subscribed to this feed")
    }
}

export interface SubscribeToSourceInput {
    rawRssLink: string
    userId: string
}

export async function subscribeToSource(
    input: SubscribeToSourceInput,
    deps: {
        sources: SourceRepository
        subscriptions: SubscriptionRepository
        posts: PostRepository
        userPosts: UserPostRepository
    },
): Promise<Subscription> {
    const rssLink = await canonicalizeRssLink(input.rawRssLink)
    const existing = await deps.subscriptions.find(input.userId, rssLink)
    if (existing) {
        throw new AlreadySubscribed()
    }

    const source = await deps.sources.findByLink(rssLink)
    if (!source) throw new SourceNotLoaded(rssLink)

    const posts = await deps.posts.listByLink(rssLink)
    await addUserPosts({
        userIds: [input.userId],
        posts,
        readState: "read",
    }, deps)

    const subscription = new Subscription({
        userId: input.userId,
        rssLink,
    })
    await deps.subscriptions.create(subscription)
    return subscription
}
