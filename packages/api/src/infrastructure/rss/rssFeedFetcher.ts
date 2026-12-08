import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    resolveSourceLink,
    type SourceLinkResolver,
} from "../../application/sources/resolveSourceLink.js"
import { createSourceFetch } from "./sourceTransport.js"
import {
    NO_TRUSTED_FEED_HOSTS,
    type TrustedFeedHosts,
} from "../../domain/sources/canonicalizeRssLink.js"
import Parser from "rss-parser"
import type {
    FeedFetcher,
    FeedFetchOptions,
    FetchedFeed,
    FetchedFeedItem,
} from "../../application/feeds/feedFetcher.js"
import {
    channelIdFromLink,
    showIdFromLink,
} from "../../domain/sources/sourceLink.js"
import { fetchSpotifyShow } from "./spotifyShow.js"
import type { SpotifyApi } from "../spotify/spotifyApi.js"
import { fetchSpotifyShowFromApi } from "../spotify/spotifyEpisodes.js"
import { fetchYoutubeFeed } from "./youtubeFeed.js"

type ImageValue =
    | string
    | {
          url?: string
          href?: string
          type?: string
          medium?: string
          $?: { url?: string; href?: string; type?: string; medium?: string }
      }
type RssItem = {
    mediaThumbnail?: ImageValue | ImageValue[]
    mediaContent?: ImageValue | ImageValue[]
    itunesImage?: ImageValue
}

export class RssFeedFetcher implements FeedFetcher, SourceLinkResolver {
    constructor(
        private readonly fetchPage: typeof fetch = createSourceFetch(),
        private readonly trustedHosts: TrustedFeedHosts = NO_TRUSTED_FEED_HOSTS,
        /** Polls Spotify shows through the Web API; without it, through the show's web page. */
        private readonly spotify?: SpotifyApi,
    ) {}

    /** The production reader, optionally with dev/test-only trusted feed hosts. */
    static guarded(
        trustedHosts: TrustedFeedHosts = NO_TRUSTED_FEED_HOSTS,
        spotify?: SpotifyApi,
    ) {
        return new RssFeedFetcher(
            createSourceFetch({ trustedHosts }),
            trustedHosts,
            spotify,
        )
    }

    resolve(rawRssLink: string): Promise<string> {
        return resolveSourceLink(rawRssLink, this.fetchPage, this.trustedHosts)
    }

    private parser = new Parser<Record<string, never>, RssItem>({
        customFields: {
            item: [
                ["media:thumbnail", "mediaThumbnail", { keepArray: true }],
                ["media:content", "mediaContent", { keepArray: true }],
                ["itunes:image", "itunesImage", { keepArray: false }],
            ],
        },
    })

    async fetch(
        rssLink: string,
        options?: FeedFetchOptions,
    ): Promise<FetchedFeed> {
        let failure: SourceUnavailable | undefined
        const fetchProvider: typeof fetch = async (...args) => {
            try {
                return await this.fetchPage(...args)
            } catch (error) {
                if (error instanceof SourceUnavailable) failure = error
                throw error
            }
        }
        try {
            if (
                channelIdFromLink(rssLink) &&
                new URL(rssLink).pathname.endsWith("/videos.xml")
            ) {
                return await fetchYoutubeFeed(
                    rssLink,
                    fetchProvider,
                    options?.existingSourceImageUrl,
                )
            }
            if (showIdFromLink(rssLink))
                return this.spotify
                    ? await fetchSpotifyShowFromApi(rssLink, this.spotify)
                    : await fetchSpotifyShow(rssLink, fetchProvider)

            const response = await fetchProvider(rssLink, {
                headers: {
                    accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
                },
                signal: AbortSignal.timeout(15_000),
            })
            if (!response.ok) throw new Error("This RSS feed could not be read")
            const feed = await this.parser.parseString(await response.text())
            const items: FetchedFeedItem[] = []
            const feedImage =
                imageUrl(feed.itunes?.image) ?? imageUrl(feed.image?.url)
            const sourceImage = feedImage ?? websiteFavicon(feed.link, rssLink)

            for (const item of feed.items) {
                const id = item.guid ?? item.link
                if (!id) continue
                const itemImage =
                    imageUrl(item.mediaThumbnail) ??
                    imageUrl(item.mediaContent) ??
                    imageUrl(item.itunesImage) ??
                    imageUrl(
                        item.enclosure?.type?.startsWith("image/")
                            ? item.enclosure.url
                            : undefined,
                    ) ??
                    imageFromHtml(item.content ?? "") ??
                    imageFromHtml(item.summary ?? "")
                items.push({
                    id,
                    title: item.title ?? "",
                    link: item.link ?? "",
                    pubDate: item.pubDate ?? "",
                    content: item.content ?? "",
                    contentSnippet: item.contentSnippet ?? "",
                    summary: item.summary ?? "",
                    ...((itemImage ?? feedImage)
                        ? { imageUrl: itemImage ?? feedImage }
                        : {}),
                })
            }

            return {
                title: feed.title,
                kind: "posts",
                ...(sourceImage ? { imageUrl: sourceImage } : {}),
                fetchedAt: new Date(),
                items,
            }
        } catch (error) {
            throw failure ?? error
        }
    }
}

function websiteFavicon(
    websiteLink: unknown,
    rssLink: string,
): string | undefined {
    for (const candidate of [websiteLink, rssLink]) {
        if (typeof candidate !== "string") continue
        try {
            const url = new URL(candidate)
            if (url.protocol !== "https:" && url.protocol !== "http:") continue
            return `https://${url.host}/favicon.ico`
        } catch {
            // Try the feed URL when the website link is malformed.
        }
    }
    return undefined
}

function imageUrl(value: unknown): string | undefined {
    const values = Array.isArray(value) ? value : [value]
    for (const entry of values) {
        const candidates =
            typeof entry === "string"
                ? [entry]
                : isRecord(entry)
                  ? [entry, isRecord(entry.$) ? entry.$ : undefined]
                  : []
        for (const candidate of candidates) {
            const value =
                typeof candidate === "string"
                    ? candidate
                    : isRecord(candidate)
                      ? (candidate.url ?? candidate.href)
                      : undefined
            const type = isRecord(candidate) ? candidate.type : undefined
            const medium = isRecord(candidate) ? candidate.medium : undefined
            if (typeof value !== "string") continue
            if (typeof type === "string" && !type.startsWith("image/")) continue
            if (typeof medium === "string" && medium !== "image") continue
            try {
                const url = new URL(value.trim())
                if (url.protocol === "https:") return url.toString()
            } catch {
                // Ignore malformed image URLs from feed metadata.
            }
        }
    }
    return undefined
}

function imageFromHtml(value: string): string | undefined {
    const match = value.match(
        /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i,
    )
    const source = match?.[1] ?? match?.[2] ?? match?.[3]
    return imageUrl(source?.replaceAll("&amp;", "&"))
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
}
