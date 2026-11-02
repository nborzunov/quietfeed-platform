import type { Post } from "../../domain/posts/post.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import { addUserPosts } from "./addUserPosts.js"

export async function addPostsForSubscribers(
    rssLink: string,
    posts: Post[],
    deps: {
        subscriptions: SubscriptionRepository
        userPosts: UserPostRepository
    },
): Promise<void> {
    const subscribers = await deps.subscriptions.listByLink(rssLink)
    await addUserPosts({
        userIds: subscribers.map((subscriber) => subscriber.userId),
        posts,
        readState: "unread",
    }, deps)
}
