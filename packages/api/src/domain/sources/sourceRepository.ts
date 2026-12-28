import type { Source } from "./source.js"

export interface SourceRepository {
    serializeRefresh?<T>(
        rssLink: string,
        work: (overlapped?: boolean) => Promise<T>,
    ): Promise<T>
    /**
     * Call inside the subscribe transaction, before reading the Source's Posts.
     * Waits for a crawl of this Source that is storing Posts to commit, and keeps
     * the next one from storing any until this transaction ends. So a subscriber
     * either sees a crawl's Posts (and starts them read) or is seen by it (the
     * Posts are new after subscribing): a crawl overlapping a subscribe never
     * notifies the new subscriber about Posts that already existed.
     */
    lockForSubscribe(rssLink: string): Promise<Source | null>
    list(): Promise<Source[]>
    /** Includes every Source so the scheduler can preserve its stagger. */
    listForCrawl(): Promise<{ source: Source; hasActiveSubscribers: boolean }[]>
    listByLinks(rssLinks: string[]): Promise<Source[]>
    findByLink(rssLink: string): Promise<Source | null>
    save(source: Source): Promise<void>
    /** Whether any Source, `except` this one, was fetched successfully after `since`. */
    anyReachedSince(since: Date, except?: string): Promise<boolean>
    /**
     * Whether the last attempt of any other Source matching `links` (`*` is
     * any text) could be read, of those tried after `since`; undefined when
     * none was tried.
     */
    neighboursReadable(
        rssLink: string,
        links: readonly string[],
        since: Date,
    ): Promise<boolean | undefined>
}
