import type { SourceKind } from "../../domain/sources/source.js"

export interface FetchedFeed {
    title?: string
    kind?: SourceKind
    imageUrl?: string
    fetchedAt: Date
    items: FetchedFeedItem[]
    /**
     * What stands in for Posts the platform has hidden from everyone: it
     * replaces those already stored, and the others never arrive.
     */
    withdrawn?: FetchedFeedItem[]
    /** The platform answered, but asks not to be polled again before this time. */
    retryAt?: number
    /**
     * Older pages of this poll could not be read, so Posts since the last
     * complete poll may be missing: the next one reads back to it again.
     */
    cutShort?: true
}

export interface FetchedFeedItem {
    id: string
    title: string
    link: string
    pubDate: string
    content: string
    contentSnippet: string
    summary: string
    imageUrl?: string
    /** The platform withholds the picture, so one stored before goes too. */
    imageWithheld?: true
}

export interface FeedFetchOptions {
    existingSourceImageUrl?: string
    /** Every Post up to here was polled already; undefined on the first poll. */
    since?: Date
}

export interface FeedFetcher {
    fetch(rssLink: string, options?: FeedFetchOptions): Promise<FetchedFeed>
}
