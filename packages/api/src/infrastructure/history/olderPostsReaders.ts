import type {
    OlderPostsReader,
    OlderPostsReaders,
} from "../../application/feeds/olderPostsReader.js"
import { channelIdFromLink } from "../../domain/sources/sourceLink.js"
import { YouTubeOlderPosts } from "../youtube/youtubeOlderPosts.js"

export interface OlderPostsReadersOptions {
    /** The YouTube Data API key; without it YouTube channels load nothing older. */
    youtubeApiKey?: string
    fetchApi?: typeof fetch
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

/**
 * Picks each platform's older-Posts reader. YouTube is the only one so far;
 * Spotify, WordPress and Substack add a branch here.
 */
export function olderPostsReaders(
    options: OlderPostsReadersOptions,
): OlderPostsReaders {
    const youtube: OlderPostsReader | undefined = options.youtubeApiKey
        ? new YouTubeOlderPosts(options.youtubeApiKey, options.fetchApi)
        : undefined
    let warned = false
    return {
        readerFor(rssLink) {
            if (!isYoutubeChannelFeed(rssLink)) return undefined
            if (!youtube && !warned) {
                warned = true
                options.log.warn(
                    {},
                    "YOUTUBE_API_KEY is not set: YouTube channels do not load older Posts",
                )
            }
            return youtube
        },
    }
}
