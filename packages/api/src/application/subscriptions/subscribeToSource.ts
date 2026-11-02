import type { PostRepository } from "../../domain/posts/postRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import { refreshSource } from "../sources/refreshSource.js"
import { addPostsForSubscribers } from "../userPosts/addPostsForSubscribers.js"

export { InvalidRssLink } from "../sources/refreshSource.js"

export const FRESH_FOR_MS = 15 * 60 * 1000

export class AlreadySubscribed extends Error {
    constructor() {
        super("user already has this rssLink stored")
    }
}

export interface SubscribeToSourceInput {
    rssLink: string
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
    const existing = await deps.subscriptions.find(input.userId, input.rssLink)
    if (existing) {
        throw new AlreadySubscribed()
    }

    const source = await deps.sources.findByLink(input.rssLink)
    let posts
    if (!source) {
        posts = await refreshSource(input.rssLink, deps)
    } else if (source.isStale(new Date())) {
        posts = await refreshSource(input.rssLink, deps)
        await addPostsForSubscribers(input.rssLink, posts, deps)
    } else {
        posts = await deps.posts.listByLink(input.rssLink)
    }

    for (const post of posts) {
        const alreadyThere = await deps.userPosts.find(input.userId, post.id)
        if (alreadyThere) continue

        await deps.userPosts.create(new UserPost({
            userId: input.userId,
            postId: post.id,
            rssLink: post.rssLink,
        }))
    }

    const subscription = new Subscription({
        userId: input.userId,
        rssLink: input.rssLink,
    })
    await deps.subscriptions.create(subscription)
    return subscription
}
