import Parser from "rss-parser"
import type { FeedFetcher, FetchedFeed, FetchedFeedItem } from "../../application/feeds/feedFetcher.js"

export class RssFeedFetcher implements FeedFetcher {
    private parser = new Parser()

    async fetch(rssLink: string): Promise<FetchedFeed> {
        console.log('fetch on ', rssLink)
        const feed = await this.parser.parseURL(rssLink)
        const items: FetchedFeedItem[] = []

        for (const item of feed.items) {
            const id = item.guid ?? item.link
            if (!id) continue
            items.push({
                id,
                title: item.title!,
                link: item.link!,
                pubDate: item.pubDate!,
                content: item.content!,
                contentSnippet: item.contentSnippet!,
                summary: item.summary!
            })
        }

        return {
            title: feed.title,
            fetchedAt: new Date(),
            items,
        }
    }
}