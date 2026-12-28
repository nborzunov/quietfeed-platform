import { olderPostsReaders } from "../history/olderPostsReaders.js"
import { crawlerUserAgent } from "../http/crawlerUserAgent.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { createSourceFetch } from "../rss/sourceTransport.js"
import { spotifyApiFromConfig } from "../spotify/spotifyConfig.js"
import { checkPlatforms } from "./checkPlatforms.js"

/*
 * `pnpm --filter api platforms:check`: does each platform still answer as our
 * adapters expect? Needs no database; run weekly by
 * `.github/workflows/platforms.yml`. A failure makes the command fail.
 */

try {
    // The keys of a local setup; CI gives them in the environment.
    process.loadEnvFile()
} catch {
    // There is no `.env`.
}
/** A secret that GitHub lacks arrives as an empty text. */
const setting = (name: string) => process.env[name]?.trim() || undefined

const log = { warn: console.warn, error: console.error }
const userAgent = crawlerUserAgent(setting("WEB_ORIGIN"))
const youtubeApiKey = setting("YOUTUBE_API_KEY")
const spotify = spotifyApiFromConfig(
    {
        SPOTIFY_CLIENT_ID: setting("SPOTIFY_CLIENT_ID"),
        SPOTIFY_CLIENT_SECRET: setting("SPOTIFY_CLIENT_SECRET"),
        SPOTIFY_MARKET: setting("SPOTIFY_MARKET") ?? "US",
    },
    log,
)
const feeds = RssFeedFetcher.guarded(undefined, userAgent, spotify)

const checks = await checkPlatforms(
    {
        links: feeds,
        feeds,
        olderPosts: olderPostsReaders({
            youtubeApiKey,
            spotify,
            fetchSource: createSourceFetch({ userAgent }),
            log: { warn: (_details, message) => console.warn(message) },
        }),
        missingKeys: {
            ...(youtubeApiKey ? {} : { youtube: "YOUTUBE_API_KEY" }),
            ...(spotify
                ? {}
                : { spotify: "SPOTIFY_CLIENT_ID or SPOTIFY_CLIENT_SECRET" }),
        },
    },
    ({ platform, result, detail }) =>
        console.log(`${platform}: ${result} (${detail})`),
)
if (checks.some(({ result }) => result === "failed")) process.exitCode = 1
