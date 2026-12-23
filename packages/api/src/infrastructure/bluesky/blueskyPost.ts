import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { shortPostText } from "../../domain/posts/shortPost.js"
import { messages as m } from "../i18n/en.js"
import {
    escapeHtml,
    imageHtml,
    linkHtml,
    paragraphsHtml,
    webUrl,
} from "../platforms/postHtml.js"

/** `uri` is what it labels: an account's id, or one of its records. */
export type BlueskyLabel = { val?: string; uri?: string }

export type BlueskyAuthor = {
    did?: string
    handle?: string
    displayName?: string
    avatar?: string
    labels?: BlueskyLabel[]
}

type Facet = {
    index?: { byteStart?: number; byteEnd?: number }
    features?: { $type?: string; uri?: string; did?: string; tag?: string }[]
}

type EmbedImage = {
    fullsize?: string
    alt?: string
    aspectRatio?: { width?: number; height?: number }
}

type QuotedRecord = {
    $type?: string
    uri?: string
    author?: BlueskyAuthor
    value?: { text?: string }
    labels?: BlueskyLabel[]
}

/** The embed views this reader shows; other kinds leave only the text. */
type Embed = {
    $type?: string
    images?: EmbedImage[]
    items?: EmbedImage[]
    external?: {
        uri?: string
        title?: string
        description?: string
        thumb?: string
    }
    thumbnail?: string
    playlist?: string
    alt?: string
    aspectRatio?: { width?: number; height?: number }
    media?: Embed
    record?: QuotedRecord & { record?: QuotedRecord }
}

export type BlueskyFeedItem = {
    post: {
        uri: string
        author?: BlueskyAuthor
        record?: {
            text?: string
            createdAt?: string
            facets?: Facet[]
            reply?: { root?: { uri?: string }; parent?: { uri?: string } }
        }
        embed?: Embed
        labels?: BlueskyLabel[]
        indexedAt?: string
    }
    reason?: { $type?: string }
}

const POST_URI =
    /^at:\/\/(did:[a-z]+:[\w.:%-]+)\/app\.bsky\.feed\.post\/([\w.~:-]+)$/

/** The account asked apps not to show it to people who are not signed in. */
export function hiddenFromSignedOut(author: BlueskyAuthor | undefined) {
    return (author?.labels ?? []).some(
        (label) => label?.val === "!no-unauthenticated",
    )
}

/** What Bluesky itself hides until the viewer agrees to see it. */
const SENSITIVE = ["porn", "sexual", "nudity", "graphic-media", "gore"]
/** Bluesky's moderators cover the whole post or account with a warning. */
const COVERED = "!warn"
/** They hide it from everyone. */
const HIDDEN = "!hide"

function labelled(labels: BlueskyLabel[] | undefined, names: string[]) {
    return (labels ?? []).some((label) => names.includes(label?.val ?? ""))
}

/** Labels on the account as a whole, not on its profile (name and avatar). */
function accountLabels(author: BlueskyAuthor | undefined): BlueskyLabel[] {
    return (author?.labels ?? []).filter(
        (label) => !label?.uri?.startsWith("at://"),
    )
}

export function hiddenByModerators(author: BlueskyAuthor | undefined) {
    return labelled(accountLabels(author), [HIDDEN])
}

/** The account's avatar, unless Bluesky covers it. */
export function shownAvatar(author: BlueskyAuthor): string | undefined {
    return labelled(author.labels, [...SENSITIVE, COVERED, HIDDEN])
        ? undefined
        : webUrl(author.avatar)
}

function postLink(uri: string | undefined): string | undefined {
    const match = uri?.match(POST_URI)
    return match
        ? `https://bsky.app/profile/${match[1]}/post/${match[2]}`
        : undefined
}

/**
 * A feed entry as a Post of the account `did`: its own posts, quote posts
 * and threads. Reposts and replies to other people are left out.
 */
export function blueskyPost(
    did: string,
    item: BlueskyFeedItem,
): FetchedFeedItem[] {
    const post = item?.post
    const link = postLink(post?.uri)
    if (!link || !post.record || item.reason) return []
    const own = `at://${did}/`
    if (!post.uri.startsWith(own)) return []
    const { reply } = post.record
    if (
        reply &&
        !(
            reply.root?.uri?.startsWith(own) &&
            reply.parent?.uri?.startsWith(own)
        )
    )
        return []
    const pubDate = publishedAt(post.record.createdAt, post.indexedAt)
    if (!pubDate) return []

    const labels = [...(post.labels ?? []), ...accountLabels(post.author)]
    if (labelled(labels, [HIDDEN])) return []
    if (labelled(labels, [COVERED]))
        return [
            coveredPost(
                post.uri,
                link,
                pubDate,
                m.socialPost.behindWarningOnBluesky,
            ),
        ]

    const text = post.record.text ?? ""
    const sensitive = labelled(labels, SENSITIVE)
    const imageUrl = sensitive ? undefined : leadPicture(post.embed)
    const content =
        paragraphsHtml(richText(text, post.record.facets ?? [])) +
        embedHtml(post.embed, link, sensitive)
    const words = shortPostText(text.trim() || wordlessTitle(post.embed))
    return [
        {
            id: post.uri,
            link,
            pubDate,
            content,
            summary: words.contentSnippet,
            ...words,
            ...(imageUrl ? { imageUrl } : {}),
            ...(sensitive ? { imageWithheld: true as const } : {}),
        },
    ]
}

/** What replaces a stored post of `did` that Bluesky has hidden since. */
export function withdrawnPost(
    did: string,
    { post }: BlueskyFeedItem,
): FetchedFeedItem[] {
    const link = postLink(post?.uri)
    const pubDate = publishedAt(post?.record?.createdAt, post?.indexedAt)
    if (
        !link ||
        !pubDate ||
        !post.uri.startsWith(`at://${did}/`) ||
        !labelled(post.labels, [HIDDEN])
    )
        return []
    return [coveredPost(post.uri, link, pubDate, m.socialPost.hiddenByBluesky)]
}

/** Only that the post exists, and why it cannot be read here. */
function coveredPost(
    id: string,
    link: string,
    pubDate: string,
    title: string,
): FetchedFeedItem {
    return {
        id,
        link,
        pubDate,
        title,
        content: `<p>${title}.</p><p>${linkHtml(link, m.socialPost.openOnBluesky)}</p>`,
        contentSnippet: "",
        summary: "",
        imageWithheld: true,
    }
}

/**
 * When Bluesky itself dates the post: when it was written, but no later than
 * when the network first saw it (the author's app may claim any time).
 */
function publishedAt(
    createdAt: string | undefined,
    indexedAt: string | undefined,
): string | undefined {
    const times = [createdAt, indexedAt]
        .map((value) => Date.parse(value ?? ""))
        .filter((time) => !Number.isNaN(time))
    return times.length > 0
        ? new Date(Math.min(...times)).toISOString()
        : undefined
}

/** Escaped text with its links, mentions and hashtags, placed by UTF-8 bytes. */
function richText(text: string, facets: Facet[]): string {
    const bytes = Buffer.from(text, "utf8")
    const slice = (start: number, end?: number) =>
        escapeHtml(bytes.subarray(start, end).toString("utf8"))
    let html = ""
    let position = 0
    const ordered = facets
        .filter((facet) => facet?.index)
        .toSorted(
            (left, right) =>
                (left.index!.byteStart ?? 0) - (right.index!.byteStart ?? 0),
        )
    for (const { index, features } of ordered) {
        const start = index!.byteStart ?? -1
        const end = index!.byteEnd ?? -1
        if (start < position || end <= start || end > bytes.length) continue
        const url = features?.map(featureUrl).find(Boolean)
        const label = slice(start, end)
        html += slice(position, start)
        html += url ? linkHtml(url, label.replaceAll("\n", " ")) : label
        position = end
    }
    return html + slice(position)
}

function featureUrl(
    feature: NonNullable<Facet["features"]>[number],
): string | undefined {
    if (feature.uri) return webUrl(feature.uri)
    if (feature.did) return `https://bsky.app/profile/${feature.did}`
    if (feature.tag)
        return `https://bsky.app/hashtag/${encodeURIComponent(feature.tag)}`
    return undefined
}

function isVideo(embed: Embed): boolean {
    return Boolean(embed.thumbnail || embed.playlist)
}

/** The Post's own picture, for places that show one image. */
function leadPicture(embed: Embed | undefined): string | undefined {
    if (!embed) return undefined
    if (embed.media) return leadPicture(embed.media)
    return webUrl(
        embed.thumbnail ??
            embed.external?.thumb ??
            embedImages(embed)[0]?.fullsize,
    )
}

function embedHtml(
    embed: Embed | undefined,
    link: string,
    sensitive: boolean,
): string {
    if (!embed) return ""
    if (embed.media)
        return (
            embedHtml(embed.media, link, sensitive) +
            quoteHtml(embed.record?.record)
        )
    if (embed.record) return quoteHtml(embed.record)
    if (isVideo(embed)) {
        // A video plays on Bluesky: its picture or name leads there.
        const image = sensitive
            ? ""
            : picture({ ...embed, fullsize: embed.thumbnail })
        const name = escapeHtml(embed.alt?.trim() || m.socialPost.video)
        return `<p>${linkHtml(link, image || name)}</p>`
    }
    if (embed.external) {
        const { uri, title, description, thumb } = embed.external
        const url = webUrl(uri)
        if (!url) return ""
        const words = description?.trim()
        return (
            (thumb && !sensitive
                ? `<p>${linkHtml(url, imageHtml({ url: thumb }))}</p>`
                : "") +
            `<p>${linkHtml(url, `<strong>${escapeHtml(title?.trim() || url)}</strong>`)}` +
            `${words ? `<br>${escapeHtml(words)}` : ""}</p>`
        )
    }
    return embedImages(embed)
        .map((image) =>
            sensitive
                ? `<p>${linkHtml(image.fullsize, escapeHtml(image.alt?.trim() || m.socialPost.photo))}</p>`
                : `<p>${picture(image)}</p>`,
        )
        .join("")
}

function embedImages(embed: Embed | undefined): EmbedImage[] {
    return (embed?.images ?? embed?.items ?? []).filter((image) =>
        webUrl(image?.fullsize),
    )
}

const SHOWN_WIDTH = 1000

/** No picture worth posting is this small; 16:10 and 21:9 are ratios. */
const SMALLEST_PICTURE = 32

/** A ratio such as 16:9, where a small picture would say 64 by 64. */
function isRatio(width: number, height: number): boolean {
    const divisor = (a: number, b: number): number =>
        b === 0 ? a : divisor(b, a % b)
    const longest = Math.max(width, height)
    return (
        longest < SMALLEST_PICTURE ||
        (longest < 100 && divisor(width, height) === 1)
    )
}

function picture(image: EmbedImage): string {
    let { width = 0, height = 0 } = image.aspectRatio ?? {}
    if (width > 0 && height > 0 && isRatio(width, height)) {
        height = Math.round((SHOWN_WIDTH * height) / width)
        width = SHOWN_WIDTH
    }
    const size = width > 0 && height > 0 ? { width, height } : {}
    return imageHtml({ url: image.fullsize, alt: image.alt, ...size })
}

function quoteHtml(quoted: QuotedRecord | undefined): string {
    const link = postLink(quoted?.uri)
    // Quoted lists, feeds and removed posts have nothing to read here.
    if (!quoted || !link) return ""
    const text = quoted.value?.text?.trim()
    const labels = [...(quoted.labels ?? []), ...accountLabels(quoted.author)]
    if (
        !quoted.author ||
        hiddenFromSignedOut(quoted.author) ||
        labelled(labels, [COVERED, HIDDEN])
    )
        return `<p>${linkHtml(link, escapeHtml(link))}</p>`
    const name = quoted.author.displayName?.trim() || quoted.author.handle
    // The name stands above the quote: the web puts quotation marks inside it.
    return (
        `<p>${linkHtml(link, `<strong>${escapeHtml(name || link)}</strong>`)}</p>` +
        (text
            ? `<blockquote>${paragraphsHtml(escapeHtml(text))}</blockquote>`
            : "")
    )
}

/** What names a post that has no words: its picture, video, link or quote. */
function wordlessTitle(embed: Embed | undefined): string {
    if (!embed) return ""
    if (embed.media) return wordlessTitle(embed.media)
    if (embed.external)
        return embed.external.title?.trim() || embed.external.uri || ""
    if (isVideo(embed)) return embed.alt?.trim() || m.socialPost.video
    const [image] = embedImages(embed)
    if (image) return image.alt?.trim() || m.socialPost.photo
    if (embed.record) return m.socialPost.quotePost
    return ""
}
