import { escapeUTF8 } from "entities"
import { z } from "zod"
import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"

/** Posts per archive page: the most the archive serves (it refuses 26). */
export const SUBSTACK_PAGE_SIZE = 25

const archivePost = z.object({
    canonical_url: z.string().nullish(),
    title: z.string().nullish(),
    subtitle: z.string().nullish(),
    description: z.string().nullish(),
    post_date: z.string().nullish(),
    cover_image: z.string().nullish(),
})
type ArchivePost = z.infer<typeof archivePost>
const archivePage = z.object({
    posts: z.array(archivePost),
    nextCursor: z.string().nullish(),
})

/** The answer could not be read (cut off): trying again may work. */
export class UnreadableSubstackArchive extends Error {
    constructor() {
        super("The Substack archive answer could not be read")
        this.name = "UnreadableSubstackArchive"
    }
}

/** The response is not a page of a Substack archive. */
export class NotSubstackArchive extends Error {
    constructor() {
        super("The response is not a page of a Substack archive")
        this.name = "NotSubstackArchive"
    }
}

/**
 * Where the archive of the publication whose feed `rssLink` is lists its
 * posts, or undefined when the feed is not a Substack publication's main
 * feed (`<publication>/feed`). A publication is recognised by its
 * `*.substack.com` host, its archive on that host; or, on a custom domain,
 * by the feed's generator, its archive on the feed's host, or on the site
 * the feed names (`siteLink`) when that is a `*.substack.com` publication
 * (a custom domain's feed redirected to Substack). Another site the feed
 * names is not taken: a feed must not load another publication's posts.
 * Substack's own hosts (`substack.com`, `api.substack.com`, which serves
 * podcast feeds) are no publication.
 */
export function substackArchiveEndpoint(
    rssLink: string,
    generator: string | undefined,
    siteLink?: string,
): SubstackArchive | undefined {
    const feed = httpUrl(rssLink)
    if (!feed) return undefined
    if (!/^\/feed\/?$/.test(feed.pathname)) return undefined
    const keys = [...feed.searchParams.keys()].filter(
        (key) => !key.startsWith("utm_"),
    )
    if (keys.length > 0) return undefined
    if (isPublicationHost(feed.hostname))
        return { endpoint: archiveAt(feed), byHost: true }
    if (!isSubstackGenerator(generator)) return undefined
    const site = httpUrl(siteLink)
    return site && isPublicationHost(site.hostname)
        ? { endpoint: archiveAt(site), byHost: true }
        : { endpoint: archiveAt(feed), byHost: false }
}

/**
 * A publication's archive endpoint. `byHost` says it is on a
 * `*.substack.com` host, where Substack surely serves it; on a custom
 * domain recognised only by the feed's generator it may not be there.
 */
export type SubstackArchive = { endpoint: string; byHost: boolean }

function archiveAt(site: URL): string {
    return `${site.origin}/api/v1/archive`
}

function httpUrl(value: string | undefined): URL | undefined {
    if (!value) return undefined
    try {
        const url = new URL(value.trim())
        return url.protocol === "https:" || url.protocol === "http:"
            ? url
            : undefined
    } catch {
        return undefined
    }
}

function isPublicationHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/, "")
    if (!host.endsWith(".substack.com")) return false
    const name = host.slice(0, -".substack.com".length)
    return name !== "" && !name.includes(".") && !["api", "www"].includes(name)
}

/** A feed Substack makes names it in its generator. */
function isSubstackGenerator(generator: string | undefined): boolean {
    return generator !== undefined && /^\s*substack\b/i.test(generator)
}

export function substackArchiveUrl(
    endpoint: string,
    after: string | undefined,
): string {
    const url = new URL(endpoint)
    url.searchParams.set("sort", "new")
    url.searchParams.set("limit", String(SUBSTACK_PAGE_SIZE))
    if (after !== undefined) url.searchParams.set("cursor", after)
    return url.toString()
}

export type SubstackArchivePage = {
    items: FetchedFeedItem[]
    /** The archive's `nextCursor`; undefined after its last page. */
    next?: string
}

/**
 * One page of a publication's archive, newest first, the page after the
 * archive's cursor `after` (the first page without one). Each post is read
 * as polling reads it from the feed: its canonical URL as its id and link
 * (the feed's guid is the same URL, on `*.substack.com` and on a custom
 * domain), its title, its description (the feed's) as content, its date,
 * and its cover image, or `feedImage` without one. A paywalled post has
 * these public parts too. Throws `SourceUnavailable` from the transport,
 * `NotSubstackArchive` for an answer that is not an archive page and
 * `UnreadableSubstackArchive` for one cut off.
 */
export async function readSubstackArchive(
    fetchPage: typeof fetch,
    endpoint: string,
    after: string | undefined,
    options: { feedImage?: string; signal?: AbortSignal } = {},
): Promise<SubstackArchivePage> {
    const response = await fetchPage(substackArchiveUrl(endpoint, after), {
        headers: { accept: "application/json" },
        ...(options.signal ? { signal: options.signal } : {}),
    })
    if (!response.ok) throw new NotSubstackArchive()
    let text: string
    try {
        text = await response.text()
    } catch (error) {
        if (options.signal?.aborted) throw error
        // The connection dropped while the answer was read.
        throw new UnreadableSubstackArchive()
    }
    let body: unknown
    try {
        body = JSON.parse(text)
    } catch (error) {
        // JSON that breaks off at its end was cut off; anything else (an
        // empty answer, a page) is not an archive.
        if (endsShort(error, text)) throw new UnreadableSubstackArchive()
        throw new NotSubstackArchive()
    }
    const page = archivePage.safeParse(body)
    if (!page.success) throw new NotSubstackArchive()
    const items = page.data.posts.flatMap((post) => {
        const item = feedItem(post, options.feedImage)
        return item ? [item] : []
    })
    const next = page.data.nextCursor
    return {
        items,
        ...(next && page.data.posts.length > 0 ? { next } : {}),
    }
}

/** `JSON.parse` failed where the text ends: the answer was cut off. */
function endsShort(error: unknown, text: string): boolean {
    if (!(error instanceof SyntaxError)) return false
    if (!/^[[{]/.test(text.trimStart())) return false
    if (/end of JSON input/i.test(error.message)) return true
    const at = /at position (\d+)/.exec(error.message)?.[1]
    return at !== undefined && Number(at) >= text.trimEnd().length
}

/** A post as the feed lists it; undefined for one without a URL to id it by. */
function feedItem(
    post: ArchivePost,
    feedImage: string | undefined,
): FetchedFeedItem | undefined {
    const link = post.canonical_url?.trim()
    if (!link) return undefined
    const description = (post.description || post.subtitle || "").trim()
    const image = httpsUrl(post.cover_image) ?? feedImage
    return {
        id: link,
        title: post.title ?? "",
        link,
        pubDate: post.post_date ?? "",
        content: description ? `<p>${escapeUTF8(description)}</p>` : "",
        contentSnippet: description,
        summary: "",
        ...(image ? { imageUrl: image } : {}),
    }
}

function httpsUrl(value: string | null | undefined): string | undefined {
    if (!value) return undefined
    try {
        const url = new URL(value.trim())
        return url.protocol === "https:" ? url.toString() : undefined
    } catch {
        return undefined
    }
}
