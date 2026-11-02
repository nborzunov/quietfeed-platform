import type { Post } from "../../domain/posts/post.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"

export async function addPostsForSubscribers(
    rssLink: string,
    posts: Post[],
    deps: {
        subscriptions: SubscriptionRepository
        userPosts: UserPostRepository
    },
): Promise<void> {
    const subscribers = await deps.subscriptions.listByLink(rssLink)

    for (const post of posts) {
        for (const subscriber of subscribers) {
            const alreadyThere = await deps.userPosts.find(subscriber.userId, post.id)
            if (alreadyThere) continue

            await deps.userPosts.create(new UserPost({
                userId: subscriber.userId,
                postId: post.id,
                rssLink: post.rssLink,
            }))
        }
    }
}
