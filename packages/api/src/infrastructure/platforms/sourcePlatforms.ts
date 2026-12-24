import type { SourcePlatform } from "../../application/feeds/sourcePlatform.js"
import { BandcampSites } from "../bandcamp/bandcampSites.js"
import { BlueskyAccounts } from "../bluesky/blueskyAccounts.js"
import { MastodonAccounts } from "../mastodon/mastodonAccounts.js"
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
        new TwitchChannels(options.fetchSource),
        // Last: any site may be an instance, so it asks the site itself.
        new MastodonAccounts(options.fetchSource),
    ]
}
