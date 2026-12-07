import type { Post, PostSummary } from "../posts/post.js"
import type { Page, PageRequest } from "../pagination.js"
import type { MarkAllAsRead, PostList } from "../posts/postList.js"
import type { Source } from "../sources/source.js"
import type { UserPost } from "./userPost.js"

export type FeedPost = { userPost: UserPost; post: Post }
export type CollectionPost = FeedPost & {
    source: Source | null
    subscribed: boolean
}

/** One row of a Post list page: no Post content, which opening the Post loads. */
export type ListedPost = {
    userPost: UserPost
    post: PostSummary
    source: Source | null
    subscribed: boolean
}

export interface UserPostRepository {
    /**
     * One page of the list in its order (`isInPostList`, `comparePostListEntries`);
     * the cursor is a keyset position (`positionOf`). Throws InvalidPageCursor.
     */
    listPage(list: PostList, page: PageRequest): Promise<Page<ListedPost>>
    /** How many Posts the list holds. */
    countList(list: PostList): Promise<number>
    /** One of the user's Posts with its content, Source and Subscription state. */
    findWithPost(userId: string, postId: string): Promise<CollectionPost | null>
    /** Marks read the unread Posts the marking covers; returns exactly the changed UserPosts. */
    markAllRead(marking: MarkAllAsRead, batchId: string): Promise<UserPost[]>
    /**
     * Undo of one Mark all as read: its Posts that are still read from it (no
     * read change since) become unread; returns exactly the changed UserPosts.
     */
    markUnread(userId: string, batchId: string): Promise<UserPost[]>
    /** Sets read state (idempotent). Null when this user has no such UserPost. */
    setRead(
        userId: string,
        postId: string,
        read: boolean,
    ): Promise<UserPost | null>
    /**
     * Saves a new playback position: `record` turns the current UserPost into
     * the saved one, with nothing else changing it in between. Null when this
     * user has no such UserPost.
     */
    savePlayback(
        userId: string,
        postId: string,
        record: (current: UserPost) => UserPost,
    ): Promise<UserPost | null>
    /** The repository's clock: what "now" means for discovery times. */
    currentTime(): Promise<Date>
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
