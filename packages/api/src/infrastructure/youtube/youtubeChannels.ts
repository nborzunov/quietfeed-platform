import type {
    FeedFetchOptions,
    FetchedFeed,
} from "../../application/feeds/feedFetcher.js"
import type {
    MissingKey,
    SourcePlatform,
} from "../../application/feeds/sourcePlatform.js"
import {
    InvalidYouTubeChannel,
    InvalidYouTubePlaylist,
    UnreadableYouTubeChannel,
} from "../../domain/sources/source.js"
import {
    channelIdFromLink,
    channelOfUploadsList,
    isYoutubeHost,
    isYoutubeLink,
    playlistIdFromLink,
    youtubeFeedLink,
    youtubeListFromLink,
    youtubePageLink,
    youtubePlaylistFeedLink,
} from "../../domain/sources/sourceLink.js"
import { readSource } from "../platforms/readSource.js"
import { fetchYoutubeFeed } from "./youtubeFeed.js"
import { YouTubeOlderPosts } from "./youtubeOlderPosts.js"

const CHANNEL_FEED = /feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/

export interface YouTubeChannelsOptions {
    fetchSource: typeof fetch
    /** The YouTube Data API key; without it channels load nothing older. */
    youtubeApiKey?: string
    fetchApi?: typeof fetch
}

/**
 * YouTube channels and playlists: polled through their public video feed,
 * which is also their Source link, and their older videos through the Data API.
 * A playlist's feed holds its first 15 videos, in the playlist's own order.
 */
export class YouTubeChannels implements SourcePlatform {
    readonly olderPosts: YouTubeOlderPosts | MissingKey
    readonly #fetchSource: typeof fetch

    constructor({
        fetchSource,
        youtubeApiKey,
        fetchApi,
    }: YouTubeChannelsOptions) {
        this.#fetchSource = fetchSource
        this.olderPosts = youtubeApiKey
            ? new YouTubeOlderPosts(youtubeApiKey, fetchApi)
            : {
                  missingKey:
                      "YOUTUBE_API_KEY is not set: YouTube channels do not load older Posts",
              }
    }

    handles(link: URL): boolean {
        return isYoutubeLink(link)
    }

    owns(rssLink: string): boolean {
        return (
            URL.canParse(rssLink) &&
            (channelIdFromLink(rssLink) ?? playlistIdFromLink(rssLink)) !==
                undefined &&
            new URL(rssLink).pathname.endsWith("/videos.xml")
        )
    }

    async resolve(link: URL): Promise<string> {
        const channelId = channelIdFromLink(link.toString())
        if (channelId) return youtubeFeedLink(channelId)
        const list = youtubeListFromLink(link)
        if (list) {
            const uploadsOf = channelOfUploadsList(list)
            if (uploadsOf) return youtubeFeedLink(uploadsOf)
            const playlistId = playlistIdFromLink(link.toString())
            if (!playlistId) throw new InvalidYouTubePlaylist()
            return youtubePlaylistFeedLink(playlistId)
        }
        const page = youtubePageLink(link.toString())
        if (!page) throw new InvalidYouTubeChannel()
        return youtubeFeedLink(await this.#channelIdOnPage(page))
    }

    latest(rssLink: string, options?: FeedFetchOptions): Promise<FetchedFeed> {
        return readSource(
            this.#fetchSource,
            (fetchSource) =>
                fetchYoutubeFeed(
                    rssLink,
                    fetchSource,
                    options?.existingSourceImageUrl,
                    options?.pastCache,
                ),
            UnreadableYouTubeChannel,
        )
    }

    /** A handle or custom name's page says which channel it is. */
    async #channelIdOnPage(pageLink: string): Promise<string> {
        let response: Response
        try {
            response = await this.#fetchSource(pageLink, {
                headers: {
                    accept: "text/html",
                },
                redirect: "follow",
                signal: AbortSignal.timeout(15_000),
            })
        } catch {
            throw new UnreadableYouTubeChannel()
        }
        const finalLink = response.url.length > 0 ? response.url : pageLink
        if (
            !response.ok ||
            !URL.canParse(finalLink) ||
            !isYoutubeHost(new URL(finalLink).hostname)
        )
            throw new UnreadableYouTubeChannel()

        const match = (await response.text()).match(CHANNEL_FEED)
        if (!match) throw new UnreadableYouTubeChannel()
        return match[1]
    }
}
