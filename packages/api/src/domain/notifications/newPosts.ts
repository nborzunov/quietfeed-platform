import type { Subscription } from "../subscriptions/subscription.js"
import type { UserPost } from "../userPosts/userPost.js"
import { isBurst, type NotificationTarget } from "./notification.js"

/** New Posts of one Source that reached one user in one crawl. */
export type DiscoveredPosts = {
    userId: string
    rssLink: string
    /** In the order the crawl stored them. */
    postIds: string[]
}

/**
 * Groups the UserPosts a crawl created by user and Source, keeping only those that
 * start unread. A Post "starts unread" for a user exactly when the crawl creates the
 * user's UserPost for it as unread: Posts the user already had, Posts that arrived
 * when they (re)subscribed (created read), and Posts discovered while they were
 * unsubscribed (created read on resubscription) never qualify.
 */
export function discoveredPosts(
    created: readonly UserPost[],
): DiscoveredPosts[] {
    const groups = new Map<string, DiscoveredPosts>()
    for (const userPost of created) {
        if (userPost.readState !== "unread") continue
        const key = `${userPost.userId}\0${userPost.rssLink}`
        let group = groups.get(key)
        if (!group) {
            group = {
                userId: userPost.userId,
                rssLink: userPost.rssLink,
                postIds: [],
            }
            groups.set(key, group)
        }
        if (!group.postIds.includes(userPost.postId))
            group.postIds.push(userPost.postId)
    }
    return [...groups.values()]
}

/**
 * The notifications for Posts that started unread, for a user whose Subscription has
 * Notify on: one per Post, or one burst when there are more than BURST_THRESHOLD.
 */
export function newPostTargets(
    discovered: DiscoveredPosts,
    subscription: Subscription | null,
): Exclude<NotificationTarget, { type: "digest" }>[] {
    if (!subscription?.notify || subscription.removedAt) return []
    if (subscription.userId !== discovered.userId) return []
    if (subscription.rssLink !== discovered.rssLink) return []
    if (discovered.postIds.length === 0) return []
    if (isBurst(discovered.postIds.length))
        return [
            {
                type: "new_posts_burst",
                rssLink: discovered.rssLink,
                postIds: [...discovered.postIds],
            },
        ]
    return discovered.postIds.map((postId) => ({
        type: "new_post",
        postId,
        rssLink: discovered.rssLink,
    }))
}
