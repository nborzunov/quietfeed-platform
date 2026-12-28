import type { ArticleState } from "./fullArticle.js"
import type { Post } from "./post.js"

/** A loaded older Post's image with what tells its uses apart (#80). */
export type OlderImagePost = {
    id: string
    imageUrl: string
    link: string
    content: string
}

/** A time range: `start` inclusive, `end` exclusive. */
export type DiscoveryPeriod = { start: Date; end: Date }

/** `tries` counts this one; without the claim, where the other one stands. */
export type ArticleClaim =
    { claimed: true; tries: number } | { claimed: false; state: ArticleState }

export interface PostRepository {
    /** Post count and newest publication time per Source; undated Posts count but never are the newest. */
    publicationsByLinks(
        rssLinks: string[],
    ): Promise<Map<string, { count: number; latestAt?: Date }>>
    /** Every Post of a Source, which may be tens of thousands: for tests only. */
    listByLink(rssLink: string): Promise<Post[]>
    /** The first `limit` Posts of a Source in `newestFirst` order. */
    listNewest(rssLink: string, limit: number): Promise<Post[]>
    listByIds(ids: string[]): Promise<Post[]>
    storedIds(rssLink: string, postIds: string[]): Promise<Set<string>>
    /** Which of these Posts are stored, whatever their Source. */
    existingIds(postIds: string[]): Promise<Set<string>>
    /** Posts ordered by id after `afterId` (from the start when undefined), for batch sweeps. */
    listAfter(afterId: string | undefined, limit: number): Promise<Post[]>
    /**
     * Stores the Posts and updates the ones already stored under the same
     * Source (a Post never moves to another Source that lists its id);
     * returns the ones stored for the first time. A loaded full article stays:
     * the feed's text no longer replaces it.
     */
    saveAll(posts: Post[]): Promise<Post[]>
    /**
     * Claims loading the Post's full article, for one caller only: never asked
     * for yet, failed long enough ago with tries left, or lost by its server.
     */
    claimArticle(postId: string, now: Date): Promise<ArticleClaim>
    /** Ends a claimed load; `content` takes the place of the feed's text. */
    endArticle(
        postId: string,
        result:
            | { state: "ready"; content: string; lengthSeconds?: number }
            | { state: "none" | "failed" },
    ): Promise<void>
    /** The Source's Posts among the given ones whose length is not known. */
    lengthUnknown(rssLink: string, postIds: string[]): Promise<string[]>
    /** Records lengths in seconds, by Post id; one already known stays. */
    recordLengths(lengths: ReadonlyMap<string, number>): Promise<void>
    /** Makes the length of all the Source's Posts unknown again. */
    forgetLengths(rssLink: string): Promise<void>
    /**
     * The Source's Posts found since then whose format nobody could tell yet
     * (`Post.isShort`), of the given ones.
     */
    shortUnknown(
        rssLink: string,
        postIds: string[],
        since: Date,
    ): Promise<string[]>
    /** Records which stored videos are Shorts; one already known stays as it is. */
    recordShorts(isShort: ReadonlyMap<string, boolean>): Promise<void>
    /**
     * Stores older Posts loaded from a Source's history that no Source has
     * stored yet, with no discovery time (they were never new, so no Digest
     * lists them); leaves stored ones untouched. Returns the ones it stored.
     */
    addOlder(posts: Post[]): Promise<Post[]>
    /**
     * A page, by Post id, of a Source's Posts that have no discovery time
     * (loaded older Posts) and have an image: the image with the Post's link
     * and text, so it can tell whether the image also shows in the text (#80).
     * Leaves out images whose archiving already ended, archived or failed: a
     * load that failed and went on, or started again, asks for them only once.
     */
    olderImagePosts(
        rssLink: string,
        page: { afterId?: string; limit: number },
    ): Promise<OlderImagePost[]>
    /**
     * Posts discovered within the period from Sources the user was subscribed to at
     * discovery time, newest discovery first. Posts without a discovery time are
     * never included, nor are ones muted for the user. A Subscription keeps only its latest stretch (subscribed at,
     * removed at), so after unsubscribing and resubscribing, Posts from the earlier
     * stretch count as discovered while unsubscribed.
     */
    listDiscoveredWhileSubscribed(
        userId: string,
        period: DiscoveryPeriod,
    ): Promise<Pick<Post, "id" | "rssLink" | "title">[]>
}
