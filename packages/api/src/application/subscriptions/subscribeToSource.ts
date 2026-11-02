import type { PostRepository } from "../../domain/posts/postRepository.js"
import { canonicalizeRssLink } from "../../domain/sources/canonicalizeRssLink.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import { refreshSource } from "../sources/refreshSource.js"
import { addPostsForSubscribers } from "../userPosts/addPostsForSubscribers.js"
import { addUserPosts } from "../userPosts/addUserPosts.js"

export { InvalidRssLink } from "../sources/refreshSource.js"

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
        feeds: FeedFetcher
    },
): Promise<Subscription> {
    const rssLink = await canonicalizeRssLink(input.rawRssLink)
    const existing = await deps.subscriptions.find(input.userId, rssLink)
    if (existing) {
        throw new AlreadySubscribed()
    }

    const source = await deps.sources.findByLink(rssLink)
    let posts
    if (!source) {
        posts = await refreshSource(rssLink, deps)
    } else if (source.isStale(new Date())) {
        posts = await refreshSource(rssLink, deps)
        await addPostsForSubscribers(rssLink, posts, deps)
    } else {
        posts = await deps.posts.listByLink(rssLink)
    }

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
