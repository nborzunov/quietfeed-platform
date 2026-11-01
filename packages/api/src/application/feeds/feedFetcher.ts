export interface FetchedFeed {
    title?: string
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