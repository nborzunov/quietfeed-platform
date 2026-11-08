import Parser from "rss-parser"
import type { FeedFetcher, FetchedFeed, FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { channelIdFromLink, showIdFromLink } from "../../domain/sources/sourceLink.js"
import { fetchSpotifyShow } from "./spotifyShow.js"
import { fetchYoutubeFeed } from "./youtubeFeed.js"

export class RssFeedFetcher implements FeedFetcher {
    constructor(private readonly fetchPage: typeof fetch = fetch) {}

    private parser = new Parser()

    async fetch(rssLink: string): Promise<FetchedFeed> {
        if (channelIdFromLink(rssLink) && new URL(rssLink).pathname.endsWith("/videos.xml")) {
            return fetchYoutubeFeed(rssLink)
        }
        if (showIdFromLink(rssLink)) return fetchSpotifyShow(rssLink, this.fetchPage)

        const feed = await this.parser.parseURL(rssLink)
        const items: FetchedFeedItem[] = []

        for (const item of feed.items) {
            const id = item.guid ?? item.link
            if (!id) continue
            items.push({
                id,
                title: item.title ?? "",
                link: item.link ?? "",
                pubDate: item.pubDate ?? "",
                content: item.content ?? "",
                contentSnippet: item.contentSnippet ?? "",
                summary: item.summary ?? "",
            })
        }

        return {
            title: feed.title,
            fetchedAt: new Date(),
            items,
        }
    }
}
