import assert from "node:assert/strict"
import { test } from "node:test"
import { platformGroupOf } from "../../domain/sources/platformHealth.js"
import { PLATFORM_NAMES } from "../../domain/sources/sourceLink.js"
import { withDatabaseBefore } from "../../test/support/scratchDatabase.js"

const skip = !process.env.TEST_DATABASE_URL && "TEST_DATABASE_URL is not set"

const LINKS = [
    "https://www.youtube.com/feeds/videos.xml?channel_id=UC1",
    "https://youtube.com/feeds/videos.xml?playlist_id=PL1",
    "https://notyoutube.com/feed",
    "https://open.spotify.com/show/5R4tKNUYdD3OfF1bU40aVR",
    "https://open.spotify.com/episode/5R4tKNUYdD3OfF1bU40aVR",
    "https://bsky.app/profile/did:plc:abc",
    "https://bsky.app/profile/did:plc:abc/rss",
    "https://t.me/s/telegram",
    "https://t.me/s/Telegram",
    "https://api.soundcloud.com/users/2976616",
    "https://feeds.soundcloud.com/users/soundcloud:users:1/sounds.rss",
    "https://ghostly.bandcamp.com/music",
    "https://daily.bandcamp.com/music",
    "https://daily.bandcamp.com/feed",
    "https://vimeo.com/user469120",
    "https://vimeo.com/someone/videos/rss",
    "https://api.twitch.tv/helix/users?id=12826",
    "https://mastodon.social/api/v1/accounts/13179",
    "https://mastodon.social/api/v1/accounts/lookup",
    "https://mastodon.social/@name.rss",
    "https://medium.com/feed/@one",
    "http://one.medium.com/feed",
    "https://medium.com/feedback",
    "https://example.com/feed?u=https://t.me/s/telegram",
]

test(
    "migration 0024 gives every stored Source its platform (#129)",
    { skip },
    async () => {
        assert.deepEqual(
            new Set(LINKS.map(platformGroupOf)),
            new Set([...PLATFORM_NAMES, "rss"]),
        )
        await withDatabaseBefore(
            "0024_platform_health",
            async (pool, migrateRest) => {
                for (const link of LINKS)
                    await pool.query(
                        `insert into sources (rss_link, last_fetch_at) values ($1, now())`,
                        [link],
                    )
                await migrateRest()
                const { rows } = await pool.query<{
                    rss_link: string
                    platform: string
                }>(`select rss_link, platform from sources`)
                assert.deepEqual(
                    new Map(rows.map((row) => [row.rss_link, row.platform])),
                    new Map(LINKS.map((link) => [link, platformGroupOf(link)])),
                )
            },
        )
    },
)
