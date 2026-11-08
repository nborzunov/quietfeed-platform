import Parser from "rss-parser"
import type { FetchedFeed, FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { UnreadableYouTubeChannel } from "../../domain/sources/source.js"
import { feedText } from "./feedText.js"

type YoutubeItem = {
    id?: string
    guid?: string
    videoId?: string
    title?: string
    link?: string
    pubDate?: string
    isoDate?: string
    mediaGroup?: {
        "media:description"?: unknown
    }
}

const parser = new Parser<Record<string, never>, YoutubeItem>({
    customFields: {
        item: [
            ["media:group", "mediaGroup", { keepArray: false }],
            ["yt:videoId", "videoId"],
        ],
    },
})

export async function fetchYoutubeFeed(rssLink: string): Promise<FetchedFeed> {
    let feed
    try {
        feed = await parser.parseURL(rssLink)
    } catch {
        throw new UnreadableYouTubeChannel()
    }
    return toYoutubeFeed(feed, new Date())
}

export async function parseYoutube(xml: string, fetchedAt: Date): Promise<FetchedFeed> {
    const feed = await parser.parseString(xml)
    return toYoutubeFeed(feed, fetchedAt)
}

function toYoutubeFeed(feed: { title?: string; items: YoutubeItem[] }, fetchedAt: Date): FetchedFeed {
    const items: FetchedFeedItem[] = []
    for (const item of feed.items) {
        const videoId = text(item.videoId)
        const id = videoId || text(item.guid) || text(item.id) || text(item.link)
        if (id.length === 0) continue

        const description = firstText(item.mediaGroup?.["media:description"])
        const textFields = feedText(description)
        items.push({
            id,
            title: text(item.title),
            link: text(item.link) || (videoId.length > 0 ? `https://www.youtube.com/watch?v=${videoId}` : ""),
            pubDate: text(item.isoDate) || text(item.pubDate),
            ...textFields,
        })
    }

    const title = text(feed.title)
    return {
        title: title.length > 0 ? title : undefined,
        kind: "video",
        fetchedAt,
        items,
    }
}

function text(value: unknown): string {
    return typeof value === "string" ? value.trim() : ""
}

function firstText(value: unknown): string {
    if (typeof value === "string") return value
    if (Array.isArray(value)) return text(value[0])
    return ""
}
