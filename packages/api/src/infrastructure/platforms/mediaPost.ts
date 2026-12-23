import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { escapeHtml, paragraphsHtml, webUrl } from "./postHtml.js"

/**
 * A track, release or video as a Post, with its plain `description`; nothing
 * when it has no web address or no date.
 */
export function mediaPost(media: {
    id: string
    title: unknown
    link: unknown
    publishedAt: Date | undefined
    description?: unknown
    imageUrl?: unknown
}): FetchedFeedItem[] {
    const link = webUrl(media.link)
    const { publishedAt } = media
    if (!link || !publishedAt || Number.isNaN(publishedAt.getTime())) return []
    const text = typeof media.description === "string" ? media.description : ""
    const snippet = text.replace(/\s+/g, " ").trim()
    const imageUrl = webUrl(media.imageUrl)
    return [
        {
            id: media.id,
            title: typeof media.title === "string" ? media.title.trim() : "",
            link,
            pubDate: publishedAt.toISOString(),
            content: paragraphsHtml(escapeHtml(text.replaceAll("\r\n", "\n"))),
            contentSnippet: snippet,
            summary: snippet,
            ...(imageUrl ? { imageUrl } : {}),
        },
    ]
}
