import type { PostRepository } from "../../domain/posts/postRepository.js"
import { canonicalizeRssLink } from "../../domain/sources/canonicalizeRssLink.js"
import { SourceNotLoaded } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import { MissingUser } from "../../domain/users/user.js"
import type { UserRepository } from "../../domain/users/userRepository.js"
import type { Transaction } from "../transaction.js"
import { addUserPosts } from "../userPosts/addUserPosts.js"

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
        users: UserRepository
        transaction: Transaction
    },
): Promise<Subscription> {
    const rssLink = await canonicalizeRssLink(input.rawRssLink)
    const source = await deps.sources.findByLink(rssLink)
    if (!source) throw new SourceNotLoaded(rssLink)

    const subscription = new Subscription({
        userId: input.userId,
        rssLink,
    })
    const user = await deps.users.findById(subscription.userId)
    if (!user) throw new MissingUser(subscription.userId)
    await deps.transaction(async () => {
        await deps.subscriptions.create(subscription)
        const posts = await deps.posts.listByLink(rssLink)
        await addUserPosts({
            userIds: [input.userId],
            posts,
            readState: "read",
        }, deps)
    })
    return subscription
}
