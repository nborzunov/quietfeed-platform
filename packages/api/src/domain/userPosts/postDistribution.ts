import type { MuteReason, MuteText } from "../muting/muteRule.js"
import { muteText } from "../muting/muteText.js"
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
 * following the Source, or muted from the start for a reader it `mutes` them
 * for. Posts it had stored before keep each reader's state.
 */
export function postsForSubscribers(
    subscribers: readonly Subscription[],
    posts: readonly Post[],
    mutes: (userId: string, post: MuteText) => MuteReason | undefined,
    now: Date,
): UserPost[] {
    return posts.flatMap((post) => {
        const text = muteText(post)
        return subscribers.map(({ userId }) => {
            const arrived = new UserPost({
                userId,
                postId: post.id,
                rssLink: post.rssLink,
                readState: "unread",
            })
            const reason = mutes(userId, text)
            return reason ? arrived.muted(reason, now) : arrived
        })
    })
}
