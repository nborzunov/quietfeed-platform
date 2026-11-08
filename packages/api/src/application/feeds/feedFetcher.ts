import type { SourceKind } from "../../domain/sources/source.js"

export interface FetchedFeed {
    title?: string
    kind?: SourceKind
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
}

export interface FeedFetcher {
    fetch(rssLink: string): Promise<FetchedFeed>
}