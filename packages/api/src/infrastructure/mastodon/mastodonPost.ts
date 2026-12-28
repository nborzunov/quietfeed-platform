import { withoutTags } from "../rss/feedHtml.js"
import { decodeHTML } from "entities"
import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { shortPostText } from "../../domain/posts/shortPost.js"
import { mastodonAccountLink } from "../../domain/sources/sourceLink.js"
import { messages as m } from "../i18n/en.js"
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
    /** Its instance closed the account: it answers with no statuses. */
    suspended?: boolean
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
    poll?: { options?: { title?: string }[] } | null
}

/** The "RE: <link>" line Mastodon adds for apps that do not show quotes. */
function withoutQuoteFallback(html: string): string {
    const start = html.indexOf('<p class="quote-inline">')
    const end = start < 0 ? -1 : html.indexOf("</p>", start)
    return end < 0 ? html : html.slice(0, start) + html.slice(end + 4)
}

/** The words of a status's HTML, with its line breaks. */
export function plainText(html: string): string {
    const lines = html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(?:p|li|blockquote|pre|h\d)>/gi, "\n\n")
    return decodeHTML(withoutTags(lines)).trim()
}

/**
 * A status as a Post of the account at `origin` with id `accountId`: its own
 * posts, quote posts and threads. Boosts and replies to other people are left
 * out.
 */
export function mastodonPost(
    { origin, id: accountId }: { origin: string; id: string },
    status: MastodonStatus,
): FetchedFeedItem[] {
    if (!status?.id || !status.uri || status.reblog) return []
    const repliedTo = status.in_reply_to_account_id
    if (repliedTo && repliedTo !== accountId) return []
    const published = Date.parse(status.created_at ?? "")
    if (Number.isNaN(published)) return []

    const link = webUrl(status.url) ?? webUrl(status.uri) ?? ""
    const quoted = status.quote?.quoted_status
    const html = quoted
        ? withoutQuoteFallback(status.content ?? "")
        : (status.content ?? "")
    const text = plainText(html)
    const warning = status.spoiler_text?.trim()
    // Nothing behind a content warning shows before the Post is opened.
    const sensitive = status.sensitive === true || Boolean(warning)
    const content = [
        warning ? `<p><strong>${escapeHtml(warning)}</strong></p>` : "",
        html,
        pollHtml(status, link),
        ...(status.media_attachments ?? []).map((media) =>
            attachmentHtml(media, link, sensitive),
        ),
        // A card repeats a link in the text, so pictures take its place.
        status.media_attachments?.length || !status.card
            ? ""
            : cardHtml({
                  url: status.card.url,
                  title: status.card.title,
                  description: status.card.description,
                  // The picture of a sensitive post's link may be sensitive too.
                  image: sensitive ? undefined : status.card.image,
              }),
        statusQuote(quoted),
    ].join("")
    const imageUrl = sensitive ? undefined : leadPicture(status)
    const words = warning
        ? { title: shortPostText(warning).title, contentSnippet: "" }
        : shortPostText(text || wordlessTitle(status, sensitive))
    return [
        {
            id: postId(origin, accountId, status.id, status.uri),
            link,
            pubDate: new Date(published).toISOString(),
            content,
            summary: words.contentSnippet,
            ...words,
            ...(imageUrl ? { imageUrl } : {}),
            ...(sensitive ? { imageWithheld: true as const } : {}),
        },
    ]
}

/**
 * The status's own address, when it is on the Source's instance. Post ids are
 * shared by all Sources, so an instance never gets to use another's.
 */
function postId(origin: string, accountId: string, id: string, uri: string) {
    const own = webUrl(uri) !== undefined && new URL(uri).origin === origin
    return own
        ? uri
        : `${mastodonAccountLink(origin, accountId)}/statuses/${encodeURIComponent(id)}`
}

/** A poll's options; voting happens on the instance. */
function pollHtml(status: MastodonStatus, link: string): string {
    const options = (status.poll?.options ?? []).flatMap((option) =>
        option?.title ? [`<li>${escapeHtml(option.title)}</li>`] : [],
    )
    if (options.length === 0) return ""
    return `<ul>${options.join("")}</ul><p>${linkHtml(link, m.socialPost.voteOnMastodon)}</p>`
}

/** The Post's own picture, for places that show one image. */
function leadPicture(status: MastodonStatus): string | undefined {
    const shown = (status.media_attachments ?? []).find(
        (media) => media.type !== "audio" && webUrl(pictureUrl(media)),
    )
    return webUrl(shown ? pictureUrl(shown) : status.card?.image)
}

function pictureUrl(media: Attachment): string | undefined {
    return media.type === "image" ? media.url : media.preview_url
}

function attachmentHtml(
    media: Attachment,
    link: string,
    sensitive: boolean,
): string {
    const alt = media.description?.trim() ?? ""
    const picture = pictureUrl(media)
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
    if (media.type === "image") return m.socialPost.photo
    if (media.type === "audio") return m.socialPost.audio
    if (media.type === "video" || media.type === "gifv")
        return m.socialPost.video
    return m.socialPost.attachment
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

function wordlessTitle(status: MastodonStatus, sensitive: boolean): string {
    const [media] = status.media_attachments ?? []
    if (media) {
        // A description says what a hidden picture shows.
        const description = sensitive ? "" : media.description?.trim()
        return description || attachmentName(media)
    }
    if (status.quote?.quoted_status) return m.socialPost.quotePost
    return status.card?.title?.trim() ?? ""
}
