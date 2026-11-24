import type { Post } from "../posts/post.js"
import type { Source } from "../sources/source.js"
import type { UserPost } from "./userPost.js"

export type FeedPost = { userPost: UserPost; post: Post }
export type CollectionPost = FeedPost & {
    source: Source | null
    subscribed: boolean
}

/**
 * A Source's Posts for a reader, or that the reader has no active Subscription
 * to it (missing or removed, even when it has retained UserPosts).
 */
export type SubscriptionPosts =
    { subscribed: true; posts: FeedPost[] } | { subscribed: false }

export interface UserPostRepository {
    listInActiveSubscription(
        userId: string,
        rssLink: string,
    ): Promise<SubscriptionPosts>
    listCollection(
        userId: string,
        collection: "favorite" | "later",
    ): Promise<CollectionPost[]>
    find(userId: string, postId: string): Promise<UserPost | null>
    /** The user's states for the given Posts; Posts without one are left out. */
    listByPostIds(userId: string, postIds: string[]): Promise<UserPost[]>
    listByUserAndLink(userId: string, rssLink: string): Promise<UserPost[]>
    countUnreadByLinks(
        userId: string,
        rssLinks: string[],
    ): Promise<Map<string, number>>
    /** Active-subscription total and the Source count (including retained UserPosts). */
    unreadByUsersForSource(
        userIds: string[],
        rssLink: string,
    ): Promise<Map<string, { total: number; source: number }>>
    /** Unread Posts across the user's active Subscriptions. */
    countUnreadTotal(userId: string): Promise<number>
    /** Inserts the UserPosts the user does not have yet; returns exactly the ones it inserted. */
    addMissing(userPosts: UserPost[]): Promise<UserPost[]>
    /** Atomically toggles the current field. Null when this user has no such UserPost. */
    toggle(
        userId: string,
        postId: string,
        field: "read" | "favorite" | "later",
        at?: Date,
    ): Promise<UserPost | null>
    /** Copies existing Post ids into missing UserPosts for a Subscription. */
    seedFromSource(
        userId: string,
        rssLink: string,
        readState: UserPost["readState"],
    ): Promise<void>
    update(userPost: UserPost, collection?: "favorite" | "later"): Promise<void>
}
