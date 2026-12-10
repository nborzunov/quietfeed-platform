import type { Post } from "./post.js"

/** A time range: `start` inclusive, `end` exclusive. */
export type DiscoveryPeriod = { start: Date; end: Date }

export interface PostRepository {
    /** Post count and newest publication time per Source; undated Posts count but never are the newest. */
    publicationsByLinks(
        rssLinks: string[],
    ): Promise<Map<string, { count: number; latestAt?: Date }>>
    listByLink(rssLink: string): Promise<Post[]>
    listByIds(ids: string[]): Promise<Post[]>
    storedIds(rssLink: string, postIds: string[]): Promise<Set<string>>
    /**
     * The publication time of the Source's `rank`-th newest dated Post
     * (1 is the newest); undefined while it holds fewer dated Posts.
     */
    newestPublishedAt(rssLink: string, rank: number): Promise<Date | undefined>
    /** Posts ordered by id after `afterId` (from the start when undefined), for batch sweeps. */
    listAfter(afterId: string | undefined, limit: number): Promise<Post[]>
    /**
     * Stores the Posts and updates the ones already stored under the same
     * Source (a Post never moves to another Source that lists its id);
     * returns the ones stored for the first time.
     */
    saveAll(posts: Post[]): Promise<Post[]>
    /**
     * Stores older Posts loaded from a Source's history that no Source has
     * stored yet, with no discovery time (they were never new, so no Digest
     * lists them); leaves stored ones untouched. Returns the ones it stored.
     */
    addOlder(posts: Post[]): Promise<Post[]>
    /** Image URLs of a Source's Posts that have no discovery time (loaded older Posts). */
    olderImageUrls(rssLink: string): Promise<string[]>
    /**
     * Posts discovered within the period from Sources the user was subscribed to at
     * discovery time, newest discovery first. Posts without a discovery time are
     * never included. A Subscription keeps only its latest stretch (subscribed at,
     * removed at), so after unsubscribing and resubscribing, Posts from the earlier
     * stretch count as discovered while unsubscribed.
     */
    listDiscoveredWhileSubscribed(
        userId: string,
        period: DiscoveryPeriod,
    ): Promise<Pick<Post, "id" | "rssLink" | "title">[]>
}
