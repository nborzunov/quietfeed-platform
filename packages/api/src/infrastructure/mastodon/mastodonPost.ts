import { decodeHTML } from "entities"
import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { shortPostText } from "../../domain/posts/shortPost.js"
import {
    cardHtml,
    escapeHtml,
    imageHtml,
    linkHtml,
    quoteHtml,
    webUrl,
} from "../platforms/postHtml.js"

export type MastodonAccount = {
    id?: string
    username?: string
    acct?: string
    display_name?: string
    url?: string
    avatar_static?: string
}

type Attachment = {
    type?: string
    url?: string
    preview_url?: string
    description?: string | null
    meta?: { original?: { width?: number; height?: number } | null } | null
}

export type MastodonStatus = {
    id?: string
    uri?: string
    url?: string | null
    created_at?: string
    in_reply_to_account_id?: string | null
    sensitive?: boolean
    spoiler_text?: string
    content?: string
    media_attachments?: Attachment[]
    card?: {
        url?: string
        title?: string
        description?: string
        image?: string | null
    } | null
    account?: MastodonAccount
    reblog?: unknown
    quote?: { quoted_status?: MastodonStatus | null } | null
}

/** The words of a status's HTML, with its line breaks. */
export function plainText(html: string): string {
    return decodeHTML(
        html
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/(?:p|li|blockquote|pre|h\d)>/gi, "\n\n")
            .replace(/<[^>]*>/g, ""),
    ).trim()
}

/**
 * A status as a Post of the account `accountId`: its own posts, quote posts
 * and threads. Boosts and replies to other people are left out.
 */
export function mastodonPost(
    accountId: string,
    status: MastodonStatus,
): FetchedFeedItem[] {
    if (!status?.id || !status.uri || status.reblog) return []
    const repliedTo = status.in_reply_to_account_id
    if (repliedTo && repliedTo !== accountId) return []
    const published = Date.parse(status.created_at ?? "")
    if (Number.isNaN(published)) return []

    const link = webUrl(status.url) ?? webUrl(status.uri) ?? ""
    const text = plainText(status.content ?? "")
    const warning = status.spoiler_text?.trim()
    const content = [
        warning ? `<p><strong>${escapeHtml(warning)}</strong></p>` : "",
        status.content ?? "",
        ...(status.media_attachments ?? []).map((media) =>
            attachmentHtml(media, link, status.sensitive === true),
        ),
        // A card repeats a link in the text, so pictures take its place.
        status.media_attachments?.length || !status.card
            ? ""
            : cardHtml({
                  url: status.card.url,
                  title: status.card.title,
                  description: status.card.description,
                  // The picture of a sensitive post's link may be sensitive too.
                  image: status.sensitive ? undefined : status.card.image,
              }),
        statusQuote(status.quote?.quoted_status),
    ].join("")
    const words = warning
        ? { title: shortPostText(warning).title, contentSnippet: "" }
        : shortPostText(text || wordlessTitle(status))
    return [
        {
            id: status.uri,
            link,
            pubDate: new Date(published).toISOString(),
            content,
            summary: content,
            ...words,
        },
    ]
}

function attachmentHtml(
    media: Attachment,
    link: string,
    sensitive: boolean,
): string {
    const alt = media.description?.trim() ?? ""
    const picture = media.type === "image" ? media.url : media.preview_url
    // Anything but a picture plays on the instance, so it leads there.
    const target = media.type === "image" ? media.url : link
    if (sensitive || media.type === "audio" || !webUrl(picture))
        return `<p>${linkHtml(target, escapeHtml(alt || attachmentName(media)))}</p>`
    const image = imageHtml({
        url: picture,
        alt,
        width: media.meta?.original?.width,
        height: media.meta?.original?.height,
    })
    return `<p>${media.type === "image" ? image : linkHtml(link, image)}</p>`
}

function attachmentName(media: Attachment): string {
    if (media.type === "image") return "Photo"
    if (media.type === "audio") return "Audio"
    if (media.type === "video" || media.type === "gifv") return "Video"
    return "Attachment"
}

function statusQuote(quoted: MastodonStatus | null | undefined): string {
    if (!quoted) return ""
    const { account } = quoted
    const text = quoted.spoiler_text?.trim() || plainText(quoted.content ?? "")
    return quoteHtml({
        url: quoted.url ?? quoted.uri,
        name: account?.display_name?.trim() || account?.acct,
        text,
    })
}

function wordlessTitle(status: MastodonStatus): string {
    const [media] = status.media_attachments ?? []
    if (media) return media.description?.trim() || attachmentName(media)
    if (status.quote?.quoted_status) return "Quote post"
    return status.card?.title?.trim() ?? ""
}
