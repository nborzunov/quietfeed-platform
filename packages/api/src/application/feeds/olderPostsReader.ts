import type { FetchedFeedItem } from "./feedFetcher.js"

/**
 * A stored cursor the reader cannot read (edited, or from an older format).
 * Retrying the page cannot help, so the load fails at once. A daily retry
 * that cannot read its stored cursor makes the retry after it start again
 * from the newest page (`SourceHistory.failFromStart`).
 */
export class InvalidOlderPostsCursor extends Error {
    constructor() {
        super("The stored older-Posts cursor cannot be read")
        this.name = "InvalidOlderPostsCursor"
    }
}

/**
 * One page of a Source's older Posts, newest first, as the platform lists
 * them. Item ids must match the ids polling gives the same Posts.
 */
export interface OlderPostsPage {
    items: FetchedFeedItem[]
    /** Opaque position of the following page; undefined after the last. */
    next?: string
}

/**
 * Reads one platform's history of a Source, one page per call. `cursor` is
 * undefined for the first (newest) page, then the previous page's `next`.
 * A Source the platform no longer has (a deleted channel) reads as a last,
 * empty page; where the platform cannot tell deleted from paused, only its
 * first page does. Throws on provider failures (quota, network, 5xx); the job
 * retries them with backoff. Throws `InvalidOlderPostsCursor` for a cursor
 * it cannot read, and rethrows an abort from `signal` as it is.
 */
export interface OlderPostsReader {
    readPage(
        rssLink: string,
        cursor: string | undefined,
        options?: { signal?: AbortSignal },
    ): Promise<OlderPostsPage>
}

/**
 * The seam each platform plugs into (YouTube, Spotify, and RSS feeds with
 * WordPress and Substack paging). Undefined when the Source's platform has no reader, or its
 * reader is not configured (a missing API key): the Source then loads only
 * what polling finds.
 */
export interface OlderPostsReaders {
    readerFor(rssLink: string): OlderPostsReader | undefined
}
