import type {
    OlderPostsReader,
    OlderPostsReaders,
} from "../../application/feeds/olderPostsReader.js"
import {
    channelIdFromLink,
    showIdFromLink,
} from "../../domain/sources/sourceLink.js"
import { platformOfSource } from "../../application/feeds/sourcePlatform.js"
import { sourcePlatforms } from "../platforms/sourcePlatforms.js"
import { RssOlderPosts } from "../rss/rssOlderPosts.js"
import { createSourceFetch } from "../rss/sourceTransport.js"
import type { SpotifyApi } from "../spotify/spotifyApi.js"
import { SpotifyOlderPosts } from "../spotify/spotifyEpisodes.js"
import { YouTubeOlderPosts } from "../youtube/youtubeOlderPosts.js"

export interface OlderPostsReadersOptions {
    /** The YouTube Data API key; without it YouTube channels load nothing older. */
    youtubeApiKey?: string
    /** The Spotify Web API with the owner's app; without it Spotify shows load nothing older. */
    spotify?: SpotifyApi
    fetchApi?: typeof fetch
    /** The guarded Source transport RSS feeds and WordPress blogs are read through. */
    fetchSource?: typeof fetch
    log: { warn(details: object, message: string): void }
}

function isYoutubeChannelFeed(rssLink: string): boolean {
    try {
        return (
            channelIdFromLink(rssLink) !== undefined &&
            new URL(rssLink).pathname.endsWith("/videos.xml")
        )
    } catch {
        return false
    }
}

function isSpotifyShow(rssLink: string): boolean {
    try {
        return showIdFromLink(rssLink) !== undefined
    } catch {
        return false
    }
}

/** A platform's reader, or undefined with one warning when it is not configured. */
function configured(
    reader: OlderPostsReader | undefined,
    missing: string,
    log: OlderPostsReadersOptions["log"],
): () => OlderPostsReader | undefined {
    let warned = false
    return () => {
        if (!reader && !warned) {
            warned = true
            log.warn({}, missing)
        }
        return reader
    }
}

/**
 * Picks each platform's older-Posts reader: YouTube and Spotify through
 * their APIs, the platforms with an adapter through it, and every other Source through its RSS feed (WordPress blogs
 * and Substack publications page further).
 */
export function olderPostsReaders(
    options: OlderPostsReadersOptions,
): OlderPostsReaders {
    const youtube = configured(
        options.youtubeApiKey
            ? new YouTubeOlderPosts(options.youtubeApiKey, options.fetchApi)
            : undefined,
        "YOUTUBE_API_KEY is not set: YouTube channels do not load older Posts",
        options.log,
    )
    const spotify = configured(
        options.spotify ? new SpotifyOlderPosts(options.spotify) : undefined,
        "SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not set: Spotify shows do not load older Posts",
        options.log,
    )
    const fetchSource = options.fetchSource ?? createSourceFetch()
    const rss = new RssOlderPosts(fetchSource)
    const platforms = sourcePlatforms(fetchSource)
    return {
        readerFor(rssLink) {
            if (isYoutubeChannelFeed(rssLink)) return youtube()
            if (isSpotifyShow(rssLink)) return spotify()
            return platformOfSource(platforms, rssLink) ?? rss
        },
    }
}
