import { inlineImageUrls } from "../images/imageOrigins.js"
import type { ArticleState } from "./fullArticle.js"

export class InvalidPost extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class Post {
    readonly id: string
    readonly rssLink: string
    readonly title: string
    readonly link: string
    /** When the Source says it was published; unknown when it gave no readable date. */
    readonly publishedAt?: Date
    readonly content: string
    readonly contentSnippet: string
    readonly summary: string
    readonly imageUrl?: string
    /**
     * The Source withholds this Post's picture (marked as sensitive), so one
     * stored before is cleared. Said while saving only, never stored.
     */
    readonly imageWithheld?: true
    /** When a crawl first stored this Post; unknown for Posts stored before tracking began. */
    readonly discoveredAt?: Date
    /** A YouTube video in the Shorts format; absent while nobody could tell. */
    readonly isShort?: boolean
    /** The audio file of a podcast episode, or of an article read aloud. */
    readonly audioUrl?: string
    /** How long the Post takes, in seconds; absent while unknown. */
    readonly lengthSeconds?: number
    /** Where loading the full article from its page stands; absent before anyone asked. */
    readonly article?: ArticleState

    constructor(input: {
        id: string
        rssLink: string
        title: string
        link: string
        publishedAt?: Date
        content: string
        contentSnippet: string
        summary: string
        imageUrl?: string
        imageWithheld?: boolean
        discoveredAt?: Date
        isShort?: boolean
        audioUrl?: string
        lengthSeconds?: number
        article?: ArticleState
    }) {
        const id = input.id.trim()
        const rssLink = input.rssLink.trim()
        if (id.length === 0) throw new InvalidPost("Post id is required")
        if (rssLink.length === 0)
            throw new InvalidPost("Post rssLink is required")

        this.id = id
        this.rssLink = rssLink
        this.title = input.title
        this.link = input.link
        if (input.publishedAt) this.publishedAt = input.publishedAt
        this.content = input.content
        this.contentSnippet = input.contentSnippet
        this.summary = input.summary
        if (input.imageUrl) this.imageUrl = input.imageUrl
        else if (input.imageWithheld) this.imageWithheld = true
        if (input.discoveredAt) this.discoveredAt = input.discoveredAt
        if (input.isShort !== undefined) this.isShort = input.isShort
        if (input.audioUrl) this.audioUrl = input.audioUrl
        if (input.lengthSeconds) this.lengthSeconds = input.lengthSeconds
        if (input.article) this.article = input.article
    }
}

/** What a Post list row shows: everything but the content. */
export type PostSummary = Pick<
    Post,
    | "id"
    | "rssLink"
    | "title"
    | "link"
    | "publishedAt"
    | "contentSnippet"
    | "imageUrl"
    | "discoveredAt"
    | "lengthSeconds"
> & {
    /** The first image in the content, for a row thumbnail when the feed gave none. */
    leadImageUrl?: string
}

/** The lead image of HTML that starts at its first `<img>` tag. */
export function leadImageUrl(html: string, link: string): string | undefined {
    return inlineImageUrls(html, link)[0]
}

export function postSummary(post: Post): PostSummary {
    const lead = leadImageUrl(post.content, post.link)
    return {
        id: post.id,
        rssLink: post.rssLink,
        title: post.title,
        link: post.link,
        ...(post.publishedAt ? { publishedAt: post.publishedAt } : {}),
        contentSnippet: post.contentSnippet,
        ...(post.imageUrl ? { imageUrl: post.imageUrl } : {}),
        ...(post.discoveredAt ? { discoveredAt: post.discoveredAt } : {}),
        ...(post.lengthSeconds ? { lengthSeconds: post.lengthSeconds } : {}),
        ...(lead ? { leadImageUrl: lead } : {}),
    }
}

/** Longer text is no date, and the patterns for one would take long on it. */
const LONGEST_DATE_TEXT = 200

/**
 * Reads the publication date a feed sent: RFC 822/1123, RFC 850 or ISO 8601
 * text, as the 0011 migration read the dates stored before it. Undefined when
 * the text is empty or no format reads it.
 */
export function parsePublicationDate(text: string): Date | undefined {
    const trimmed = text.trim()
    if (trimmed.length === 0) return undefined
    const direct = Date.parse(trimmed)
    if (!Number.isNaN(direct)) return new Date(direct)
    if (trimmed.length > LONGEST_DATE_TEXT) return undefined
    const cleaned = trimmed
        .replace(/\s*\([^)]*\)\s*$/, "")
        .replace(/^[A-Za-z]+,\s*/, "")
        .replace(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})/, "$1 $2 $3")
    const parsed = Date.parse(cleaned)
    return Number.isNaN(parsed) ? undefined : new Date(parsed)
}

type Publication = { id: string; publishedAt?: Date }

/** Newest publication first; undated Posts last; ties by id. */
function comparePublication(left: Publication, right: Publication): number {
    const leftTime = left.publishedAt?.getTime()
    const rightTime = right.publishedAt?.getTime()
    if (
        leftTime !== undefined &&
        rightTime !== undefined &&
        leftTime !== rightTime
    )
        return rightTime - leftTime
    if ((leftTime === undefined) !== (rightTime === undefined))
        return leftTime === undefined ? 1 : -1
    if (left.id < right.id) return -1
    if (left.id > right.id) return 1
    return 0
}

/** Posts a Source preview returns; the Add dialog shows the first three. */
export const PREVIEW_POSTS = 10

export function newestFirst<T extends Publication>(items: readonly T[]): T[] {
    return items.toSorted(comparePublication)
}
