import { createSourceFetch } from "../rss/sourceTransport.js"
import Parser from "rss-parser"
import type {
    FetchedFeed,
    FetchedFeedItem,
} from "../../application/feeds/feedFetcher.js"
import { UnreadableYouTubeChannel } from "../../domain/sources/source.js"
import {
    channelIdFromLink,
    isYoutubeHost,
    playlistIdFromLink,
} from "../../domain/sources/sourceLink.js"
import { playlistPostId } from "../../domain/posts/feedPostId.js"
import { feedText } from "../rss/feedText.js"

const LEGACY_YOUTUBE_FAVICON_URL = "https://www.youtube.com/favicon.ico"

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

/** One for each feed: a feed it crashes on leaves it unable to read the next. */
const newParser = () =>
    new Parser<{ channelId?: string }, YoutubeItem>({
        customFields: {
            // A playlist's owner.
            feed: [["yt:channelId", "channelId"] as never],
            item: [
                ["media:group", "mediaGroup", { keepArray: false }],
                ["yt:videoId", "videoId"],
            ],
        },
    })

export async function fetchYoutubeFeed(
    rssLink: string,
    fetchPage: typeof fetch = createSourceFetch(),
    existingSourceImageUrl?: string,
    pastCache = false,
): Promise<FetchedFeed> {
    let feed
    try {
        const response = await fetchPage(
            pastCache ? uncached(rssLink) : rssLink,
            {
                headers: {
                    accept: "application/atom+xml, application/xml, text/xml",
                },
                signal: AbortSignal.timeout(15_000),
            },
        )
        if (!response.ok) throw new UnreadableYouTubeChannel()
        feed = await newParser().parseString(await response.text())
    } catch {
        throw new UnreadableYouTubeChannel()
    }
    const imageUrl = isChannelAvatar(existingSourceImageUrl)
        ? existingSourceImageUrl
        : await fetchChannelAvatar(
              channelIdFromLink(rssLink) ?? text(feed.channelId),
              fetchPage,
          )
    return toYoutubeFeed(
        feed,
        new Date(),
        imageUrl,
        playlistIdFromLink(rssLink),
    )
}

/**
 * YouTube answers with a copy up to 15 minutes old, which can lack the video
 * a Notice was about. An address it has not seen has no copy (tried on
 * 2026-12-29).
 */
function uncached(rssLink: string): string {
    const link = new URL(rssLink)
    link.searchParams.set("at", String(Date.now()))
    return link.toString()
}

function toYoutubeFeed(
    feed: { title?: string; items: YoutubeItem[] },
    fetchedAt: Date,
    imageUrl?: string,
    playlistId?: string,
): FetchedFeed {
    const items: FetchedFeedItem[] = []
    for (const item of feed.items) {
        const videoId = text(item.videoId)
        const id =
            videoId || text(item.guid) || text(item.id) || text(item.link)
        if (id.length === 0) continue

        const description = firstText(item.mediaGroup?.["media:description"])
        const textFields = feedText(description)
        items.push({
            id: playlistId ? playlistPostId(playlistId, id) : id,
            title: text(item.title),
            link:
                text(item.link) ||
                (videoId.length > 0
                    ? `https://www.youtube.com/watch?v=${videoId}`
                    : ""),
            pubDate: text(item.isoDate) || text(item.pubDate),
            ...textFields,
            ...(/^[A-Za-z0-9_-]{11}$/.test(videoId)
                ? {
                      imageUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
                  }
                : {}),
        })
    }

    const title = text(feed.title)
    return {
        title: title.length > 0 ? title : undefined,
        kind: "video",
        ...(imageUrl ? { imageUrl } : {}),
        fetchedAt,
        items,
    }
}

async function fetchChannelAvatar(
    channelId: string,
    fetchPage: typeof fetch,
): Promise<string | undefined> {
    if (!channelId) return undefined

    try {
        const channelPage = `https://www.youtube.com/channel/${channelId}`
        const response = await fetchPage(channelPage, {
            headers: {
                accept: "text/html",
            },
            redirect: "follow",
            signal: AbortSignal.timeout(8_000),
        })
        if (!response.ok) return undefined

        const finalUrl = response.url.length > 0 ? response.url : channelPage
        if (!isYoutubeHost(new URL(finalUrl).hostname)) return undefined
        return openGraphImage(await response.text())
    } catch {
        // The public channel page may block or change its HTML; the YouTube favicon remains the fallback.
        return undefined
    }
}

function openGraphImage(html: string): string | undefined {
    for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
        const property =
            htmlAttribute(tag, "property") ?? htmlAttribute(tag, "name")
        if (property?.toLowerCase() !== "og:image") continue
        const value = htmlAttribute(tag, "content")?.replaceAll("&amp;", "&")
        const imageUrl = secureImageUrl(value)
        if (isChannelAvatar(imageUrl)) return imageUrl
    }
    return undefined
}

function htmlAttribute(tag: string, attribute: string): string | undefined {
    const escaped = attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const match = tag.match(
        new RegExp(
            `\\b${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
            "i",
        ),
    )
    return match?.[1] ?? match?.[2] ?? match?.[3]
}

function secureImageUrl(value: string | undefined): string | undefined {
    if (!value) return undefined
    try {
        const url = new URL(value)
        return url.protocol === "https:" ? url.toString() : undefined
    } catch {
        return undefined
    }
}

function isYoutubeVideoThumbnail(value: string): boolean {
    try {
        const url = new URL(value)
        return (
            url.hostname === "i.ytimg.com" &&
            /\/(?:vi|vi_webp)\//.test(url.pathname)
        )
    } catch {
        return false
    }
}

function isChannelAvatar(value: string | undefined): value is string {
    return Boolean(
        value &&
        value !== LEGACY_YOUTUBE_FAVICON_URL &&
        !isYoutubeVideoThumbnail(value),
    )
}

function text(value: unknown): string {
    return typeof value === "string" ? value.trim() : ""
}

function firstText(value: unknown): string {
    if (typeof value === "string") return value
    if (Array.isArray(value)) return text(value[0])
    return ""
}
