import type { Post } from "./post.js"

/** A time range: `start` inclusive, `end` exclusive. */
export type DiscoveryPeriod = { start: Date; end: Date }

export interface PostRepository {
    latestPublicationByLinks(rssLinks: string[]): Promise<Map<string, string>>
    countByLinks(rssLinks: string[]): Promise<Map<string, number>>
    listByLink(rssLink: string): Promise<Post[]>
    listByIds(ids: string[]): Promise<Post[]>
    /** Posts ordered by id after `afterId` (from the start when undefined), for batch sweeps. */
    listAfter(afterId: string | undefined, limit: number): Promise<Post[]>
    saveAll(posts: Post[]): Promise<void>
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
    ): Promise<Post[]>
}
