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
    /**
     * Someone only looks at the Source: its newest Posts are enough, also
     * where the platform answers with the whole history at once.
     */
    newestOnly?: boolean
}

export interface FeedFetcher {
    fetch(rssLink: string, options?: FeedFetchOptions): Promise<FetchedFeed>
}
