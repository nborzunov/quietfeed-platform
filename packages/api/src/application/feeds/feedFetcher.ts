import type { SourceKind } from "../../domain/sources/source.js"

export interface FetchedFeed {
    title?: string
    kind?: SourceKind
    imageUrl?: string
    fetchedAt: Date
    items: FetchedFeedItem[]
}

export interface FetchedFeedItem {
    id: string,
    title: string,
    link: string,
    pubDate: string,
    content: string,
    contentSnippet: string,
    summary: string,
    imageUrl?: string,
}

export interface FeedFetchOptions {
    existingSourceImageUrl?: string
}

export interface FeedFetcher {
    fetch(rssLink: string, options?: FeedFetchOptions): Promise<FetchedFeed>
}
