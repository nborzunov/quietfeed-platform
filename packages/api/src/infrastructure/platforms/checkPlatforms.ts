import { setTimeout as pause } from "node:timers/promises"
import type {
    FeedFetcher,
    FetchedFeedItem,
} from "../../application/feeds/feedFetcher.js"
import type { OlderPostsReaders } from "../../application/feeds/olderPostsReader.js"
import type { SourceLinkResolver } from "../../application/sources/resolveSourceLink.js"
import { failureReasonOf } from "../../domain/sources/platformHealth.js"
import {
    blueskyProfileLink,
    bandcampSiteLink,
    mastodonAccountLink,
    PLATFORM_NAMES,
    soundCloudArtistLink,
    spotifyShowLink,
    telegramChannelLink,
    twitchChannelLink,
    vimeoCreatorLink,
    youtubeFeedLink,
    type PlatformName,
} from "../../domain/sources/sourceLink.js"

/** A public account that is unlikely to go: as a reader pastes it, and its Source link. */
type KnownAccount = { link: string; source: string }

/** Mostly each platform's own account, and those the recorded answers are from. */
export const KNOWN_ACCOUNTS: Record<PlatformName, KnownAccount> = {
    youtube: {
        link: "https://www.youtube.com/@YouTube",
        source: youtubeFeedLink("UCBR8-60-B28hp2BmDPdntcQ"),
    },
    spotify: {
        link: "https://open.spotify.com/show/3IM0lmZxpFAY7CwMuv9H4g?si=check",
        source: spotifyShowLink("3IM0lmZxpFAY7CwMuv9H4g"),
    },
    bluesky: {
        link: "https://bsky.app/profile/bsky.app",
        source: blueskyProfileLink("did:plc:z72i7hdynmk6r22z27h6tvur"),
    },
    telegram: {
        link: "https://t.me/telegram",
        source: telegramChannelLink("telegram"),
    },
    soundcloud: {
        link: "https://soundcloud.com/flume",
        source: soundCloudArtistLink("2976616"),
    },
    bandcamp: {
        link: "https://ghostly.bandcamp.com/",
        source: bandcampSiteLink("ghostly"),
    },
    vimeo: {
        link: "https://vimeo.com/beeple",
        source: vimeoCreatorLink("469120"),
    },
    twitch: {
        link: "https://www.twitch.tv/twitch",
        source: twitchChannelLink("12826"),
    },
    mastodon: {
        link: "https://mastodon.social/@Mastodon",
        source: mastodonAccountLink("https://mastodon.social", "13179"),
    },
    medium: {
        link: "https://medium.com/@ev",
        source: "https://medium.com/feed/@ev",
    },
}

export type PlatformCheck = {
    platform: PlatformName
    result: "works" | "skipped" | "failed"
    detail: string
}

export interface CheckPlatformsDeps {
    links: SourceLinkResolver
    feeds: FeedFetcher
    olderPosts: OlderPostsReaders
    /** Settings a platform lacks: it is skipped. */
    missingKeys: Partial<Record<PlatformName, string>>
    /** Before a platform that failed is asked once more. */
    secondTryAfterMs?: number
}

/** The platform answered, but not with what we read from it. */
class Changed extends Error {}

/**
 * Reads one known account on each platform as the app would: its link, its
 * newest Posts and a page of older ones. One after another, and once more
 * when that fails, because a single failure may only be the network's.
 */
export async function checkPlatforms(
    deps: CheckPlatformsDeps,
    onChecked: (check: PlatformCheck) => void = () => {},
): Promise<PlatformCheck[]> {
    const checks: PlatformCheck[] = []
    for (const platform of PLATFORM_NAMES) {
        let check = await checkPlatform(platform, deps)
        if (check.result === "failed") {
            await pause(deps.secondTryAfterMs ?? 30_000)
            check = await checkPlatform(platform, deps)
        }
        checks.push(check)
        onChecked(check)
    }
    return checks
}

async function checkPlatform(
    platform: PlatformName,
    deps: CheckPlatformsDeps,
): Promise<PlatformCheck> {
    const missing = deps.missingKeys[platform]
    if (missing)
        return { platform, result: "skipped", detail: `${missing} is not set` }
    try {
        const detail = await readAccount(KNOWN_ACCOUNTS[platform], deps)
        return { platform, result: "works", detail }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const reason =
            error instanceof Changed ? "changed" : failureReasonOf(error)
        return { platform, result: "failed", detail: `${reason}: ${message}` }
    }
}

/** Says what was read; throws when any of it is not as expected. */
async function readAccount(
    { link, source }: KnownAccount,
    { links, feeds, olderPosts }: CheckPlatformsDeps,
): Promise<string> {
    const resolved = await links.resolve(link)
    if (resolved !== source)
        throw new Changed(`${link} leads to ${resolved}, not to ${source}`)

    const feed = await feeds.fetch(source)
    if (!feed.title) throw new Changed("the account has no title")
    assertPosts(feed.items, "newest Posts")

    const reader = olderPosts.readerFor(source)
    if (!reader) throw new Changed("nothing reads its older Posts")
    const page = await reader.readPage(source, undefined)
    assertPosts(page.items, "older Posts")
    // Else every Post would be stored twice.
    const known = new Set(feed.items.map((item) => item.id))
    if (!page.items.some((item) => known.has(item.id)))
        throw new Changed("older Posts have other ids than the newest ones")
    return `${feed.items.length} newest Posts, ${page.items.length} on the first page of older ones`
}

function assertPosts(items: readonly FetchedFeedItem[], what: string): void {
    if (items.length === 0) throw new Changed(`no ${what}`)
    const complete = items.filter(
        (item) =>
            item.id &&
            item.title &&
            URL.canParse(item.link) &&
            !Number.isNaN(Date.parse(item.pubDate)),
    )
    if (complete.length === 0)
        throw new Changed(`${what} lack an id, a title, a link or a date`)
}
