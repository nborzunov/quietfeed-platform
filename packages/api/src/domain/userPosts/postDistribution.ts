import type { Post } from "../posts/post.js"
import type { Subscription } from "../subscriptions/subscription.js"
import { UserPost } from "./userPost.js"

/*
 * Subscribing stores nothing: Posts a Source already has, and Posts found while
 * the reader was unsubscribed, keep the default state, read (ADR 0001).
 */

/**
 * The Post is in the reader's feed through its Source: they follow the Source,
 * or followed it when the Post was found. Posts found after they unsubscribed
 * are not theirs until they subscribe again. A Post they hold a stored state
 * for is in their feed whatever this says (a Favorite outlives unsubscribing).
 * The PostgreSQL repository mirrors this rule in SQL.
 */
export function followedWhenFound(
    subscription: Pick<Subscription, "removedAt"> | null | undefined,
    post: Pick<Post, "discoveredAt">,
): boolean {
    if (!subscription) return false
    if (!subscription.removedAt) return true
    return (
        post.discoveredAt === undefined ||
        post.discoveredAt.getTime() <= subscription.removedAt.getTime()
    )
}

/**
 * Posts a crawl stores for the first time are unread for everyone already
 * following the Source. Posts it had stored before keep each reader's state.
 * While polls are `catchingUp` they also find Posts from before a reader
 * followed; those keep the default state, as any that came before them.
 */
export function postsForSubscribers(
    subscribers: readonly Subscription[],
    posts: readonly Post[],
    catchingUp = false,
): UserPost[] {
    return posts.flatMap((post) =>
        subscribers
            .filter(
                ({ subscribedAt }) =>
                    !catchingUp ||
                    !post.publishedAt ||
                    post.publishedAt.getTime() >= subscribedAt.getTime(),
            )
            .map(
                ({ userId }) =>
                    new UserPost({
                        userId,
                        postId: post.id,
                        rssLink: post.rssLink,
                        readState: "unread",
                    }),
            ),
    )
}
