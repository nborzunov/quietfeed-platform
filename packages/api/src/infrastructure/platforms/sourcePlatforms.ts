import type {
    PlatformLinks,
    SourcePlatform,
} from "../../application/feeds/sourcePlatform.js"
import { BandcampSites } from "../bandcamp/bandcampSites.js"
import { BlueskyAccounts } from "../bluesky/blueskyAccounts.js"
import { MastodonAccounts } from "../mastodon/mastodonAccounts.js"
import { MediumLinks } from "../medium/mediumLinks.js"
import { SoundCloudArtists } from "../soundcloud/soundCloudArtists.js"
import {
    SpotifyShows,
    type SpotifyShowsOptions,
} from "../spotify/spotifyShows.js"
import { TelegramChannels } from "../telegram/telegramChannels.js"
import { VimeoCreators } from "../vimeo/vimeoCreators.js"
import {
    YouTubeChannels,
    type YouTubeChannelsOptions,
} from "../youtube/youtubeChannels.js"

/** `fetchSource` is the guarded Source transport. */
export type SourcePlatformsOptions = YouTubeChannelsOptions &
    SpotifyShowsOptions

/**
 * Every platform with its own adapter, asked in order. A link none of them
 * handles is read as RSS.
 */
export function sourcePlatforms(
    options: SourcePlatformsOptions,
): SourcePlatform[] {
    return [
        new YouTubeChannels(options),
        new SpotifyShows(options),
        new BlueskyAccounts(options.fetchSource),
        new TelegramChannels(options.fetchSource),
        new SoundCloudArtists(options.fetchSource),
        new BandcampSites(options.fetchSource),
        new VimeoCreators(options.fetchSource),
        // Last: any site may be an instance, so it asks the site itself.
        new MastodonAccounts(options.fetchSource),
    ]
}

/**
 * Everything that resolves a pasted link, asked in order: sites whose Sources
 * are RSS feeds, then the platforms, whose last one asks any site.
 */
export function platformLinks(
    platforms: readonly SourcePlatform[],
    fetchSource: typeof fetch,
): PlatformLinks[] {
    return [new MediumLinks(fetchSource), ...platforms]
}
