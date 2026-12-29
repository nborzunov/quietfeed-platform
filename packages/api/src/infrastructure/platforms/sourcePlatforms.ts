import type {
    PlatformLinks,
    SourcePlatform,
} from "../../application/feeds/sourcePlatform.js"
import type { PlatformName } from "../../domain/sources/sourceLink.js"
import type { TrustedFeedHosts } from "../../domain/sources/canonicalizeRssLink.js"
import { ApplePodcastsLinks } from "../applePodcasts/applePodcastsLinks.js"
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
import { TwitchChannels } from "../twitch/twitchChannels.js"
import { VimeoCreators } from "../vimeo/vimeoCreators.js"
import {
    YouTubeChannels,
    type YouTubeChannelsOptions,
} from "../youtube/youtubeChannels.js"

/** `fetchSource` is the guarded Source transport. */
export type SourcePlatformsOptions = YouTubeChannelsOptions &
    SpotifyShowsOptions

/** The platforms with an adapter; Medium's Sources are plain RSS feeds. */
type AdapterName = Exclude<PlatformName, "medium">

/** Each platform's adapter, in the order they are asked. */
function platformsByName(options: SourcePlatformsOptions) {
    return {
        youtube: new YouTubeChannels(options),
        spotify: new SpotifyShows(options),
        bluesky: new BlueskyAccounts(options.fetchSource),
        telegram: new TelegramChannels(options.fetchSource),
        soundcloud: new SoundCloudArtists(options.fetchSource),
        bandcamp: new BandcampSites(options.fetchSource),
        vimeo: new VimeoCreators(options.fetchSource),
        twitch: new TwitchChannels(options.fetchSource),
        // Last: any site may be an instance, so it asks the site itself.
        mastodon: new MastodonAccounts(options.fetchSource),
    } satisfies Record<AdapterName, SourcePlatform>
}

/**
 * Every platform with its own adapter, asked in order. A link none of them
 * handles is read as RSS.
 */
export function sourcePlatforms(
    options: SourcePlatformsOptions,
): SourcePlatform[] {
    return Object.values(platformsByName(options))
}

/**
 * Everything that resolves a pasted link, asked in order: sites whose Sources
 * are RSS feeds, then the platforms, whose last one asks any site.
 */
export function platformLinks(
    platforms: readonly SourcePlatform[],
    fetchSource: typeof fetch,
    trustedHosts?: TrustedFeedHosts,
): PlatformLinks[] {
    return [
        new MediumLinks(fetchSource),
        new ApplePodcastsLinks(fetchSource, trustedHosts),
        ...platforms,
    ]
}
