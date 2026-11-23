import type { UserPost } from "./userPost.js"

export interface UserPostRepository {
    listCollection(
        userId: string,
        collection: "favorite" | "later",
    ): Promise<UserPost[]>
    find(userId: string, postId: string): Promise<UserPost | null>
    listByUserAndLink(userId: string, rssLink: string): Promise<UserPost[]>
    countUnreadByLinks(
        userId: string,
        rssLinks: string[],
    ): Promise<Map<string, number>>
    /** Unread Posts across the user's active Subscriptions. */
    countUnreadTotal(userId: string): Promise<number>
    /** Inserts the UserPosts the user does not have yet; returns exactly the ones it inserted. */
    addMissing(userPosts: UserPost[]): Promise<UserPost[]>
    update(userPost: UserPost, collection?: "favorite" | "later"): Promise<void>
}
