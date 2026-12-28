import { isYoutubeLink } from "./sourceLink.js"

export class ShortsNotSupported extends Error {
    constructor() {
        super("Only YouTube Subscriptions have Shorts")
    }
}

/** The Source is a YouTube channel or playlist, which may hold Shorts. */
export function mayHoldShorts(rssLink: string): boolean {
    return isYoutubeLink(new URL(rssLink))
}

/**
 * The YouTube video a Post links to. A Short is a video published in YouTube's
 * Shorts format; YouTube's feeds link one under `/shorts/`, so such a link
 * settles it, while a `/watch` link alone does not rule it out.
 */
export function youtubeVideo(
    link: string,
): { id: string; linkedAsShort: boolean } | null {
    let url: URL
    try {
        url = new URL(link)
    } catch {
        return null
    }
    if (!/^(www\.|m\.)?youtube\.com$/.test(url.hostname)) return null
    const short = /^\/shorts\/([\w-]{11})\/?$/.exec(url.pathname)?.[1]
    if (short) return { id: short, linkedAsShort: true }
    const id = url.pathname === "/watch" ? url.searchParams.get("v") : null
    return id && /^[\w-]{11}$/.test(id) ? { id, linkedAsShort: false } : null
}
