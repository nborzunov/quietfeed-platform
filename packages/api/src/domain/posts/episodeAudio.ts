/** A file attached to a feed item (RSS `enclosure`). */
export type Enclosure = { url?: unknown; type?: unknown }

const AUDIO_FILE = /\.(?:mp3|m4a|m4b|aac|ogg|oga|opus|wav|flac)$/i

/**
 * Where an attached audio file plays from; undefined for any other file. Asked
 * for over https even when the feed says http: a page on https may not play
 * anything else.
 */
export function episodeAudioUrl({ url, type }: Enclosure): string | undefined {
    if (typeof url !== "string" || !URL.canParse(url.trim())) return undefined
    const address = new URL(url.trim())
    if (address.protocol !== "https:" && address.protocol !== "http:")
        return undefined
    const mime = typeof type === "string" ? type.trim().toLowerCase() : ""
    const isAudio =
        mime.startsWith("audio/") ||
        // Some feeds give no type, or one that says nothing.
        (["", "application/octet-stream"].includes(mime) &&
            AUDIO_FILE.test(address.pathname))
    if (!isAudio) return undefined
    address.protocol = "https:"
    return address.toString()
}

/**
 * Whether an RSS feed is a podcast's: its channel is filed under an iTunes
 * category, which podcast directories require, and most of its items have
 * audio. Audio alone does not tell: Substack publications attach voice-overs
 * to articles, and name an iTunes author and owner but never a category.
 */
export function isPodcastFeed(feed: {
    itunesCategory: boolean
    items: readonly { audioUrl?: string }[]
}): boolean {
    const episodes = feed.items.filter(({ audioUrl }) => audioUrl).length
    return feed.itunesCategory && episodes * 2 > feed.items.length
}
