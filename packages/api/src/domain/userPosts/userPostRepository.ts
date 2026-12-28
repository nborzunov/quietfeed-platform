import type { Post, PostSummary } from "../posts/post.js"
import type { Page, PageRequest } from "../pagination.js"
import type { MarkAllAsRead, PostList } from "../posts/postList.js"
import type { SearchVisibility } from "../search/postSearchIndex.js"
import type { Source, SourceKind } from "../sources/source.js"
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

/**
 * Stores a reader's Post state only when it differs from the default
 * (`UserPost.isDefault`). Reads return the default for a Post in the reader's
 * feed that has nothing stored; writes start from it and store nothing when
 * they end at it. A Post is in the reader's feed when they have a stored state
 * for it or `followedWhenFound` holds.
 */
/** A page of a Post list, and where the list ends so far. */
export type ListedPage = Page<ListedPost> & {
    /**
     * The last listed Post's position (the request's cursor when the page is
     * empty; null for an empty list read from its start). Listing from it
     * later returns Posts stored after the end since, such as older Posts
     * that arrived while the reader was at the end.
     */
    endCursor: string | null
}

export interface UserPostRepository {
    /**
     * One page of the list in its order (`isInPostList`, `comparePostListEntries`);
     * the cursor is a keyset position (`positionOf`). Throws InvalidPageCursor.
     */
    listPage(list: PostList, page: PageRequest): Promise<ListedPage>
    /** How many Posts the list holds. */
    countList(list: PostList): Promise<number>
    /**
     * What a global search may find for the user: every Post of their active
     * Subscriptions, and their Favorite and Later Posts of other Sources. Both
     * only from Sources of the Kind and the one Source asked for, if any.
     */
    searchableBy(
        userId: string,
        filters: { kind?: SourceKind; rssLink?: string },
    ): Promise<SearchVisibility>
    /** Those Posts with the user's state, in any order; ones that are gone are left out. */
    listByIds(userId: string, postIds: string[]): Promise<ListedPost[]>
    /** A Post in the user's feed with its content, Source and Subscription state. */
    findWithPost(userId: string, postId: string): Promise<CollectionPost | null>
    /**
     * Marks read the unread Posts the marking covers; returns exactly the
     * changed UserPosts. Only the latest marking can be undone: an earlier
     * one's Posts no longer belong to its batch.
     */
    markAllRead(marking: MarkAllAsRead, batchId: string): Promise<UserPost[]>
    /**
     * Undo of one Mark all as read: its Posts that are still read from it (no
     * read change since) become unread; returns exactly the changed UserPosts.
     */
    markUnread(userId: string, batchId: string): Promise<UserPost[]>
    /** Sets read state (idempotent). Null when the Post is not in the user's feed. */
    setRead(
        userId: string,
        postId: string,
        read: boolean,
    ): Promise<UserPost | null>
    /**
     * Saves a new playback position: `record` turns the current UserPost into
     * the saved one, with nothing else changing it in between. Null when the
     * Post is not in the user's feed.
     */
    savePlayback(
        userId: string,
        postId: string,
        record: (current: UserPost) => UserPost,
    ): Promise<UserPost | null>
    /** The repository's clock: what "now" means for discovery times. */
    currentTime(): Promise<Date>
    /** The user's state for a Post in their feed; null when it is not in it. */
    find(userId: string, postId: string): Promise<UserPost | null>
    /** The user's stored states for the given Posts; Posts in the default state are left out. */
    listByPostIds(userId: string, postIds: string[]): Promise<UserPost[]>
    /** The user's stored states for one Source's Posts. */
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
    /** Stores the UserPosts the user has nothing stored for yet; returns exactly the ones it stored. */
    addMissing(userPosts: UserPost[]): Promise<UserPost[]>
    /** Atomically toggles the current field. Null when the Post is not in the user's feed. */
    toggle(
        userId: string,
        postId: string,
        field: "read" | "favorite" | "later",
        at?: Date,
    ): Promise<UserPost | null>
}
