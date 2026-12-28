const CHANNEL_ID = /^UC[\w-]{22}$/
/** A playlist someone made; YouTube's own lists (Mixes, Watch Later, Liked) start otherwise. */
const PLAYLIST_ID = /^PL[\w-]{10,}$/
const SHOW_ID = /^[A-Za-z0-9]{22}$/

export function youtubeFeedLink(channelId: string): string {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`
}

export function youtubePlaylistFeedLink(playlistId: string): string {
    return `https://www.youtube.com/feeds/videos.xml?playlist_id=${playlistId}`
}

export function spotifyShowLink(showId: string): string {
    return `https://open.spotify.com/show/${showId}`
}

export function isYoutubeHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/, "")
    return (
        host === "youtube.com" ||
        host === "www.youtube.com" ||
        host === "m.youtube.com"
    )
}

/** YouTube's site, or its short links to videos. */
export function isYoutubeLink(link: URL): boolean {
    return (
        isYoutubeHost(link.hostname) ||
        /^(?:www\.)?youtu\.be\.?$/i.test(link.hostname)
    )
}

/** The list a YouTube link names: a playlist's page or feed, or a video opened from one. */
export function youtubeListFromLink(link: URL): string | undefined {
    if (!isYoutubeLink(link)) return undefined
    if (isYoutubeHost(link.hostname)) {
        const page = link.pathname.replace(/\/+$/, "")
        if (page === "/feeds/videos.xml")
            return link.searchParams.get("playlist_id") ?? undefined
        if (page !== "/playlist" && page !== "/watch") return undefined
    }
    return link.searchParams.get("list") ?? undefined
}

/** The public playlist a link names; undefined for any other list. */
export function playlistIdFromLink(link: string): string | undefined {
    const list = youtubeListFromLink(new URL(link))
    return list && PLAYLIST_ID.test(list) ? list : undefined
}

/** The channel whose uploads a list is: the same videos as the channel's own Source. */
export function channelOfUploadsList(list: string): string | undefined {
    const channelId = list.replace(/^UU/, "UC")
    return list.startsWith("UU") && CHANNEL_ID.test(channelId)
        ? channelId
        : undefined
}

export function isSpotifyHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/, "")
    return host === "open.spotify.com"
}

export function channelIdFromLink(link: string): string | undefined {
    const url = new URL(link)
    if (!isYoutubeHost(url.hostname)) return undefined

    const parts = url.pathname.split("/").filter(Boolean)
    if (parts[0] === "channel" && parts[1] && CHANNEL_ID.test(parts[1]))
        return parts[1]
    if (parts[0] === "feeds" && parts[1] === "videos.xml") {
        const id = url.searchParams.get("channel_id")
        if (id && CHANNEL_ID.test(id)) return id
    }
    return undefined
}

export function youtubePageLink(link: string): string | undefined {
    const url = new URL(link)
    if (!isYoutubeHost(url.hostname)) return undefined
    if (channelIdFromLink(link)) return undefined

    const parts = url.pathname.split("/").filter(Boolean)
    const handle = parts[0]?.startsWith("@") && parts[0].length > 1
    const legacy =
        (parts[0] === "c" || parts[0] === "user") && (parts[1]?.length ?? 0) > 0
    if (!handle && !legacy) return undefined

    url.search = ""
    url.hash = ""
    return url.toString()
}

export function showIdFromLink(link: string): string | undefined {
    const url = new URL(link)
    if (!isSpotifyHost(url.hostname)) return undefined

    const parts = url.pathname.split("/").filter(Boolean)
    const index = parts.indexOf("show")
    if (index < 0) return undefined
    const id = parts[index + 1]
    if (!id || !SHOW_ID.test(id)) return undefined
    return id
}

export function isBlueskyHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/, "")
    return host === "bsky.app" || host === "www.bsky.app"
}

/** A Bluesky account's Source link, by its permanent id (DID). */
export function blueskyProfileLink(did: string): string {
    return `https://bsky.app/profile/${did}`
}

export function blueskyDidFromLink(link: string): string | undefined {
    const url = new URL(link)
    if (!isBlueskyHost(url.hostname)) return undefined
    return url.pathname.match(/^\/profile\/(did:[a-z]+:[\w.:%-]+)$/)?.[1]
}

/** A Mastodon account's Source link: its id in its own instance's API. */
export function mastodonAccountLink(origin: string, id: string): string {
    return `${origin}/api/v1/accounts/${id}`
}

export function mastodonAccountFromLink(
    link: string,
): { origin: string; id: string } | undefined {
    const url = new URL(link)
    const id = url.pathname.match(/^\/api\/v1\/accounts\/(\w+)$/)?.[1]
    // Without its own words `lookup` and `search`, which are not ids.
    if (!id || id === "lookup" || id === "search") return undefined
    return { origin: url.origin, id }
}

/** A public Telegram name: a channel's, but also a person's, bot's or group's. */
const TELEGRAM_NAME = /^[a-z]\w{3,31}$/i

const telegramHost = (hostname: string) =>
    hostname.toLowerCase().replace(/^www\.|\.$/g, "")

/** Telegram's link site, its other names, and `<name>.t.me`. */
export function isTelegramHost(hostname: string): boolean {
    const host = telegramHost(hostname)
    return (
        ["t.me", "telegram.me", "telegram.dog"].includes(host) ||
        /^\w+\.t\.me$/.test(host)
    )
}

/** A Telegram channel's Source link: its public web preview. */
export function telegramChannelLink(name: string): string {
    return `https://t.me/s/${name.toLowerCase()}`
}

/** The channel of a stored Source link, in the one spelling it is stored in. */
export function telegramChannelFromLink(link: string): string | undefined {
    const name = link.match(/^https:\/\/t\.me\/s\/(\w+)$/)?.[1]
    return name && TELEGRAM_NAME.test(name) && name === name.toLowerCase()
        ? name
        : undefined
}

/** The name a link to a Telegram profile or preview gives. */
export function telegramNameFromLink(link: URL): string | undefined {
    const host = telegramHost(link.hostname)
    const parts = link.pathname.split("/").filter(Boolean)
    if (host.endsWith(".t.me")) parts.unshift(host.slice(0, -".t.me".length))
    const [name = "", ...more] = parts[0] === "s" ? parts.slice(1) : parts
    return TELEGRAM_NAME.test(name) && more.length === 0 ? name : undefined
}

/** An invitation or a message link of a private channel or group. */
export function isPrivateTelegramLink(link: URL): boolean {
    return /^\/(?:\+|joinchat\/|c\/\d)/.test(link.pathname)
}

const plainHost = (hostname: string) =>
    hostname.toLowerCase().replace(/^(?:www|m)\.|\.$/g, "")

/** SoundCloud's site, its short links included; not its RSS feeds. */
export function isSoundCloudHost(hostname: string): boolean {
    const host = plainHost(hostname)
    return host === "soundcloud.com" || host === "on.soundcloud.com"
}

/** A SoundCloud artist's Source link, by their permanent number. */
export function soundCloudArtistLink(id: string): string {
    return `https://api.soundcloud.com/users/${id}`
}

export function soundCloudArtistFromLink(link: string): string | undefined {
    return link.match(/^https:\/\/api\.soundcloud\.com\/users\/(\d+)$/)?.[1]
}

/** Parts of bandcamp.com that are not an artist's or a label's site. */
const BANDCAMP_OWN = new Set(["www", "daily", "blog", "get", "help", "api"])

export function isBandcampHost(hostname: string): boolean {
    const host = plainHost(hostname)
    const name = host.match(/^([\w-]+)\.bandcamp\.com$/)?.[1]
    return (
        host === "bandcamp.com" ||
        (name !== undefined && !BANDCAMP_OWN.has(name))
    )
}

/** A Bandcamp artist's or label's Source link: the page of its releases. */
export function bandcampSiteLink(name: string): string {
    return `https://${name.toLowerCase()}.bandcamp.com/music`
}

export function bandcampSiteFromLink(link: string): string | undefined {
    const name = link.match(/^https:\/\/([\w-]+)\.bandcamp\.com\/music$/)?.[1]
    return name && !BANDCAMP_OWN.has(name) ? name : undefined
}

/** The artist or label whose site, not one of its releases, a link opens. */
export function bandcampNameFromLink(link: URL): string | undefined {
    if (!/^\/(?:music|merch|community)?\/?$/.test(link.pathname))
        return undefined
    return bandcampSiteFromLink(
        `https://${link.hostname.toLowerCase().replace(/\.$/, "")}/music`,
    )
}

export function isVimeoHost(hostname: string): boolean {
    return plainHost(hostname) === "vimeo.com"
}

/** A Vimeo creator's Source link, by their permanent number. */
export function vimeoCreatorLink(id: string): string {
    return `https://vimeo.com/user${id}`
}

export function vimeoCreatorFromLink(link: string): string | undefined {
    return link.match(/^https:\/\/vimeo\.com\/user(\d+)$/)?.[1]
}

/** The name a link to a creator's page gives; a video's is only a number. */
export function vimeoNameFromLink(link: URL): string | undefined {
    const name = link.pathname.match(/^\/(\w+)(?:\/videos)?\/?$/)?.[1]
    return name && !/^\d+$/.test(name) ? name : undefined
}

/** Parts of medium.com that are neither a writer nor a publication. */
const MEDIUM_OWN = new Set([
    "about",
    "business",
    "creators",
    "explore-topics",
    "feed",
    "jobs-at-medium",
    "m",
    "me",
    "membership",
    "new-story",
    "p",
    "plans",
    "search",
    "tag",
    "topic",
    "topics",
])
/** An article's address ends with its id; so does a reading list's. */
const MEDIUM_ARTICLE = /(?:^|-)[0-9a-f]{8,12}$/

/** Medium's site and `<name>.medium.com`; not a publication's own domain. */
export function isMediumHost(hostname: string): boolean {
    return /^(?:[\w-]+\.)?medium\.com$/.test(plainHost(hostname))
}

/** A feed of one topic, on all of Medium or in a publication. */
export function isMediumTopicFeed(link: URL): boolean {
    return /^\/feed\/[^/]+\/./.test(link.pathname)
}

/** Where medium.com keeps the feeds of its writers and publications. */
export const MEDIUM_FEEDS = "https://medium.com/feed/"

/**
 * The feed of the writer or publication a Medium link leads to, in one
 * spelling: Medium reads names in any case. `<name>.medium.com` has its own.
 */
export function mediumFeedFromLink(link: URL): string | undefined {
    if (!isMediumHost(link.hostname)) return undefined
    const host = plainHost(link.hostname)
    const parts = link.pathname.split("/").filter(Boolean)
    if (host !== "medium.com")
        return parts.some((part) => MEDIUM_ARTICLE.test(part))
            ? undefined
            : `https://${host}/feed`
    const [name = "", ...more] = parts[0] === "feed" ? parts.slice(1) : parts
    if (!/^@?[\w.-]+$/.test(name) || MEDIUM_OWN.has(name.toLowerCase()))
        return undefined
    return more.some((part) => MEDIUM_ARTICLE.test(part))
        ? undefined
        : MEDIUM_FEEDS + name.toLowerCase()
}

export function isTwitchHost(hostname: string): boolean {
    const host = plainHost(hostname)
    return host === "twitch.tv" || host === "clips.twitch.tv"
}

/**
 * A Twitch channel's Source link, by its permanent number, which only an
 * address of Twitch's API can name.
 */
export function twitchChannelLink(id: string): string {
    return `https://api.twitch.tv/helix/users?id=${id}`
}

export function twitchChannelFromLink(link: string): string | undefined {
    return link.match(
        /^https:\/\/api\.twitch\.tv\/helix\/users\?id=(\d+)$/,
    )?.[1]
}

/** Pages of Twitch's own where a channel's name would stand. */
const TWITCH_OWN = new Set([
    "directory",
    "downloads",
    "drops",
    "following",
    "friends",
    "inventory",
    "jobs",
    "login",
    "prime",
    "search",
    "settings",
    "signup",
    "store",
    "subscriptions",
    "turbo",
    "videos",
    "wallet",
])

/** The name a link to a channel or one of its tabs gives; not to a video. */
export function twitchNameFromLink(link: URL): string | undefined {
    if (plainHost(link.hostname) !== "twitch.tv") return undefined
    const name = link.pathname
        .match(/^\/(\w+)(?:\/(?:about|clips|home|schedule|videos))?\/?$/)?.[1]
        ?.toLowerCase()
    return name && !TWITCH_OWN.has(name) ? name : undefined
}

/** Any Medium feed, also as followed before links were put in one spelling. */
function isMediumFeed(link: string): boolean {
    const { hostname, pathname } = new URL(link)
    return isMediumHost(hostname) && /^\/feed(?:\/|$)/.test(pathname)
}

/** Apple Podcasts, or a podcast in its older iTunes address. */
export function isApplePodcastsLink(link: URL): boolean {
    const host = plainHost(link.hostname)
    return (
        host === "podcasts.apple.com" ||
        (host === "itunes.apple.com" && /\/podcast\//.test(link.pathname))
    )
}

/** The show an Apple Podcasts link leads to; an episode's link names it too. */
export function applePodcastFromLink(
    link: URL,
): { id: string; country?: string } | undefined {
    const [, country, id] =
        link.pathname.match(
            /^(?:\/([a-z]{2}))?\/podcast(?:\/[^/]+)?\/id(\d{1,15})\/?$/i,
        ) ?? []
    return id
        ? { id, ...(country ? { country: country.toLowerCase() } : {}) }
        : undefined
}

/** Every platform the app knows by name, as in its Help page's address. */
export const PLATFORM_NAMES = [
    "youtube",
    "spotify",
    "bluesky",
    "telegram",
    "soundcloud",
    "bandcamp",
    "vimeo",
    "twitch",
    "mastodon",
    "medium",
] as const
export type PlatformName = (typeof PLATFORM_NAMES)[number]

/** The platforms that keep, or list, only the newest part of a Source's Posts. */
export const PARTIAL_HISTORIES = ["medium", "twitch"] as const
export type PartialHistory = (typeof PARTIAL_HISTORIES)[number]

/** What the rest of the app needs to know about one platform's Sources. */
type PlatformSources = {
    /** Whether a Source link is this platform's; the link always parses. */
    owns(rssLink: string): boolean
    /** Whether an address is on its site; null when any site may be one. */
    isSite: ((hostname: string) => boolean) | null
    /** Its Posts are Short Posts: text without a title of its own. */
    shortPosts: boolean
    /**
     * The RSS feed another reader can follow the Source by, which may be the
     * Source link itself; null when the platform has none.
     */
    feed: ((rssLink: string) => string) | null
    /**
     * The Source's page, when the Source link is not one a person can open;
     * undefined when the title does not tell its address.
     */
    page?(rssLink: string, title: string | undefined): string | undefined
    /** Its older Posts end before the Source's first one; readers are told so. */
    partialHistory?: PartialHistory
}

const itself = (rssLink: string) => rssLink

/** Every platform's Sources; any other Source is an RSS feed. */
const PLATFORM_SOURCES: Record<PlatformName, PlatformSources> = {
    youtube: {
        owns: (link) => isYoutubeHost(new URL(link).hostname),
        isSite: isYoutubeHost,
        shortPosts: false,
        feed: itself,
    },
    spotify: {
        owns: (link) => showIdFromLink(link) !== undefined,
        isSite: isSpotifyHost,
        shortPosts: false,
        feed: null,
    },
    bluesky: {
        owns: (link) => blueskyDidFromLink(link) !== undefined,
        isSite: isBlueskyHost,
        shortPosts: true,
        feed: (link) => `${link}/rss`,
    },
    mastodon: {
        owns: (link) => mastodonAccountFromLink(link) !== undefined,
        isSite: null,
        shortPosts: true,
        feed: (link) => {
            const { origin, id } = mastodonAccountFromLink(link)!
            return `${origin}/ap/users/${id}.rss`
        },
    },
    telegram: {
        owns: (link) => telegramChannelFromLink(link) !== undefined,
        isSite: isTelegramHost,
        shortPosts: true,
        feed: null,
    },
    soundcloud: {
        owns: (link) => soundCloudArtistFromLink(link) !== undefined,
        isSite: isSoundCloudHost,
        shortPosts: false,
        feed: (link) =>
            `https://feeds.soundcloud.com/users/soundcloud:users:${soundCloudArtistFromLink(link)}/sounds.rss`,
    },
    bandcamp: {
        owns: (link) => bandcampSiteFromLink(link) !== undefined,
        isSite: isBandcampHost,
        shortPosts: false,
        feed: null,
    },
    vimeo: {
        owns: (link) => vimeoCreatorFromLink(link) !== undefined,
        isSite: isVimeoHost,
        shortPosts: false,
        feed: (link) => `${link}/videos/rss`,
    },
    medium: {
        // Read as RSS: the feed holds the newest ten or so articles.
        owns: isMediumFeed,
        isSite: isMediumHost,
        shortPosts: false,
        feed: itself,
        partialHistory: "medium",
    },
    twitch: {
        owns: (link) => twitchChannelFromLink(link) !== undefined,
        isSite: isTwitchHost,
        shortPosts: false,
        feed: null,
        // A display name in Latin letters is the channel's name, in any case.
        page: (_link, title) =>
            title && /^\w+$/.test(title)
                ? `https://www.twitch.tv/${title.toLowerCase()}`
                : undefined,
        partialHistory: "twitch",
    },
}

/**
 * The platform a Source is on; undefined for an RSS feed. `sources.platform`
 * stores it, so a change of what a platform owns needs a migration.
 */
export function platformOf(rssLink: string): PlatformName | undefined {
    if (!URL.canParse(rssLink)) return undefined
    return PLATFORM_NAMES.find((name) => PLATFORM_SOURCES[name].owns(rssLink))
}

/** The platform any link leads to: a Source link, or an address on its site. */
export function platformAt(link: URL): PlatformName | undefined {
    return (
        platformOf(link.toString()) ??
        PLATFORM_NAMES.find((name) =>
            PLATFORM_SOURCES[name].isSite?.(link.hostname),
        )
    )
}

function platformSources(rssLink: string): PlatformSources | undefined {
    const name = platformOf(rssLink)
    return name && PLATFORM_SOURCES[name]
}

/**
 * The feed another reader can follow this Source by: the account's own RSS
 * feed when the Source link itself is not one; undefined when it has none.
 */
export function exportedFeedLink(rssLink: string): string | undefined {
    const platform = platformSources(rssLink)
    if (!platform) return rssLink
    return platform.feed?.(rssLink)
}

/** The page of a Source for a person to open; its Source link if unknown. */
export function sourcePageLink(rssLink: string, title?: string): string {
    return platformSources(rssLink)?.page?.(rssLink, title) ?? rssLink
}

/**
 * Whether a Source carries short social Posts: text without a title of its
 * own, whose title is the start of that text.
 */
export function carriesShortPosts(rssLink: string): boolean {
    return platformSources(rssLink)?.shortPosts ?? false
}

/** The platform that keeps this Source's older Posts only in part. */
export function partialHistoryOf(rssLink: string): PartialHistory | undefined {
    return platformSources(rssLink)?.partialHistory
}

/**
 * The Source links of each platform that is one service, so that it can fail
 * for all its Sources at once; `*` is any text. RSS sites and Mastodon servers
 * are not here: when one closes, its Sources are gone.
 */
const ONE_SERVICE_LINKS: readonly (readonly string[])[] = [
    // Channels and playlists.
    ["https://www.youtube.com/feeds/videos.xml?*"],
    [spotifyShowLink("*")],
    [blueskyProfileLink("*")],
    [telegramChannelLink("*")],
    [soundCloudArtistLink("*")],
    [bandcampSiteLink("*")],
    [vimeoCreatorLink("*")],
    [
        "https://medium.com/feed/*",
        "https://*.medium.com/feed*",
        // Links stored before Medium's were put in one spelling.
        "http://medium.com/feed/*",
        "http://*.medium.com/feed*",
    ],
    [twitchChannelLink("*")],
]

/** The links of every Source on the same service; undefined for a site of its own. */
export function neighbourLinks(rssLink: string): readonly string[] | undefined {
    return ONE_SERVICE_LINKS.find((links) =>
        links.some((link) => {
            const [start, end] = link.split("*") as [string, string]
            return (
                rssLink.startsWith(start) && rssLink.includes(end, start.length)
            )
        }),
    )
}
