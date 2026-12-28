import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { lengthInSeconds } from "../../domain/posts/postLength.js"
import { UnreadableAnswer } from "./readAnswer.js"
import { escapeHtml, paragraphsHtml, webUrl } from "./postHtml.js"

/**
 * The Posts of the entries a platform lists. One that cannot be read is left
 * out; when none can, the platform changed, which must not look like a Source
 * with nothing new.
 */
export function listedPosts<Entry>(
    entries: readonly Entry[],
    read: (entry: Entry) => FetchedFeedItem[],
): FetchedFeedItem[] {
    const items = entries.flatMap(read)
    if (entries.length > 0 && items.length === 0) throw new UnreadableAnswer()
    return items
}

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
    /** In seconds. */
    length?: unknown
}): FetchedFeedItem[] {
    const link = webUrl(media.link)
    const { publishedAt } = media
    if (!link || !publishedAt || Number.isNaN(publishedAt.getTime())) return []
    const text = typeof media.description === "string" ? media.description : ""
    const snippet = text.replace(/\s+/g, " ").trim()
    const imageUrl = webUrl(media.imageUrl)
    const lengthSeconds =
        typeof media.length === "number"
            ? lengthInSeconds(media.length)
            : undefined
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
            ...(lengthSeconds ? { lengthSeconds } : {}),
        },
    ]
}
