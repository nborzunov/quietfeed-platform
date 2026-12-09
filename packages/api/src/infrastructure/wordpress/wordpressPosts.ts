import { decodeHTML } from "entities"
import { z } from "zod"
import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { imageFromHtml } from "../rss/rssFeed.js"

/** Posts per REST API page: the most WordPress serves in one. */
export const WORDPRESS_PAGE_SIZE = 100

/** Only what a Post needs, so a page of 100 stays small. */
const FIELDS = "id,guid,link,date_gmt,title,excerpt"

const restPost = z.object({
    guid: z.object({ rendered: z.string() }).optional(),
    link: z.string(),
    date_gmt: z.string().nullish(),
    title: z.object({ rendered: z.string() }).optional(),
    excerpt: z.object({ rendered: z.string() }).optional(),
})
type RestPost = z.infer<typeof restPost>
const restPosts = z.array(restPost)

/** The answer could not be read (cut off): trying again may work. */
export class UnreadableWordPressPosts extends Error {
    constructor() {
        super("The WordPress REST API answer could not be read")
        this.name = "UnreadableWordPressPosts"
    }
}

/**
 * The answer was empty (a 204, or 200 with no body): on the first check
 * there is no API to page; for a stored cursor it is refused like a page
 * that is not JSON.
 */
export class EmptyWordPressAnswer extends Error {
    constructor() {
        super("The WordPress REST API answered with nothing")
        this.name = "EmptyWordPressAnswer"
    }
}

/** The response is not a WordPress REST API list of posts. */
export class NotWordPressPosts extends Error {
    constructor() {
        super("The response is not a WordPress REST API list of posts")
        this.name = "NotWordPressPosts"
    }
}

/** A feed made by WordPress names it in its generator. */
export function isWordPressGenerator(generator: string | undefined): boolean {
    return generator !== undefined && /wordpress/i.test(generator)
}

/**
 * Where a blog's REST API lists the posts of `rssLink`: only for the blog's
 * main post feed (`<home>/feed/`, `/feed/rss2/`, `/feed/atom/`,
 * `/index.php/feed/`, `<home>/?feed=rss2`), on the host of the home the
 * feed links to, since the API's posts are not a category, tag, archive or
 * comments feed's items, nor those of a podcast hosted elsewhere that links
 * to a WordPress site. A blog installed in a folder has its API there: at
 * `/wp-json/`, or, without pretty links, at `?rest_route=`, tried only for
 * a feed that says it is WordPress. `isUnderHome` then checks the answer.
 */
export function wordpressPostsEndpoints(
    siteLink: string | undefined,
    rssLink: string,
    wordpress: boolean,
): string[] {
    const site = httpUrl(siteLink)
    const feed = httpUrl(rssLink)
    if (!site || !feed) return []
    const host = (url: URL) => url.hostname.replace(/^www\./, "")
    if (host(feed) !== host(site)) return []
    const home = trimSlashes(site.pathname)
    if (mainFeedHome(feed) !== home) return []
    const base = `${site.origin}${home}`
    return [
        `${base}/wp-json/wp/v2/posts`,
        ...(wordpress ? [`${base}/?rest_route=/wp/v2/posts`] : []),
    ]
}

/**
 * Most posts' links are under the home `endpoint` belongs to: it lists that
 * blog, not another one on the host or a post's comments, while a few link
 * posts may point elsewhere.
 */
export function isUnderHome(
    endpoint: string,
    items: readonly { link: string }[],
): boolean {
    const url = new URL(endpoint)
    const home = trimSlashes(
        url.pathname.replace(/\/wp-json\/wp\/v2\/posts\/?$/, ""),
    )
    const host = (value: URL) => value.host.replace(/^www\./, "")
    const under = items.filter((item) => {
        const link = httpUrl(item.link)
        if (!link || host(link) !== host(url)) return false
        const path = trimSlashes(link.pathname)
        return path === home || path.startsWith(`${home}/`)
    })
    return under.length * 2 > items.length
}

/** WordPress's main post feeds; RSS 0.92 and RDF are left out (no guids). */
const MAIN_FEED_PATH = /^(.*?)(?:\/index\.php)?\/feed(?:\/(?:rss2|atom))?$/
const MAIN_FEED_TYPES = ["rss2", "atom"]

/**
 * The home path of the blog whose main post feed `feed` would be, or
 * undefined for a feed with a query other than `feed=` and tracking keys.
 */
function mainFeedHome(feed: URL): string | undefined {
    const keys = [...feed.searchParams.keys()].filter(
        (key) => !key.startsWith("utm_"),
    )
    const path = trimSlashes(feed.pathname)
    if (keys.length === 0) return path.match(MAIN_FEED_PATH)?.[1]
    if (keys.length === 1 && keys[0] === "feed")
        return MAIN_FEED_TYPES.includes(feed.searchParams.get("feed") ?? "")
            ? path.replace(/\/index\.php$/, "")
            : undefined
    return undefined
}

function trimSlashes(path: string): string {
    return path.replace(/\/+$/, "")
}

export function wordpressPostsUrl(endpoint: string, page: number): string {
    const url = new URL(endpoint)
    url.searchParams.set("per_page", String(WORDPRESS_PAGE_SIZE))
    url.searchParams.set("page", String(page))
    url.searchParams.set("_fields", FIELDS)
    return url.toString()
}

export type WordPressPostsPage = {
    items: FetchedFeedItem[]
    /** `X-WP-TotalPages`; undefined when the blog does not send it. */
    totalPages?: number
}

/**
 * One page of a blog's posts through the REST API, newest first, each as
 * polling reads it from the feed: the feed's guid as its id (the API
 * exposes the same guid; its link for an Atom feed), its excerpt as content, and `feedImage` when the
 * excerpt has no picture. Throws `SourceUnavailable` from the transport and
 * `NotWordPressPosts` for an answer that is not a list of posts.
 */
export async function readWordPressPosts(
    fetchPage: typeof fetch,
    endpoint: string,
    page: number,
    options: {
        feedImage?: string
        /** Polling ids the feed's posts by link (an Atom feed), not by guid. */
        idsAreLinks?: boolean
        signal?: AbortSignal
    } = {},
): Promise<WordPressPostsPage> {
    const response = await fetchPage(wordpressPostsUrl(endpoint, page), {
        headers: { accept: "application/json" },
        ...(options.signal ? { signal: options.signal } : {}),
    })
    if (!response.ok) throw new NotWordPressPosts()
    let text: string
    try {
        text = await response.text()
    } catch (error) {
        if (options.signal?.aborted) throw error
        // The connection dropped while the answer was read.
        throw new UnreadableWordPressPosts()
    }
    if (text.trim() === "") throw new EmptyWordPressAnswer()
    let body: unknown
    try {
        body = JSON.parse(text)
    } catch (error) {
        // JSON that breaks off at its end was cut off (a connection closed
        // early); anything else is not JSON (a page, PHP notices around
        // it), whatever its content type said.
        if (endsShort(error, text)) throw new UnreadableWordPressPosts()
        throw new NotWordPressPosts()
    }
    const posts = restPosts.safeParse(body)
    if (!posts.success) throw new NotWordPressPosts()
    const totalPages = Number(response.headers.get("x-wp-totalpages"))
    return {
        items: posts.data.map((post) => feedItem(post, options)),
        ...(Number.isInteger(totalPages) && totalPages > 0
            ? { totalPages }
            : {}),
    }
}

/** `JSON.parse` failed where the text ends: the answer was cut off. */
function endsShort(error: unknown, text: string): boolean {
    if (!(error instanceof SyntaxError)) return false
    // An empty answer, or one that never began as JSON, was not cut off.
    if (!/^[[{]/.test(text.trimStart())) return false
    if (/end of JSON input/i.test(error.message)) return true
    const at = /at position (\d+)/.exec(error.message)?.[1]
    return at !== undefined && Number(at) >= text.trimEnd().length
}

function feedItem(
    post: RestPost,
    options: { feedImage?: string; idsAreLinks?: boolean },
) {
    const excerpt = post.excerpt?.rendered.trim() ?? ""
    const image = imageFromHtml(excerpt) ?? options.feedImage
    const guid = options.idsAreLinks
        ? ""
        : decodeHTML(post.guid?.rendered ?? "")
    const item: FetchedFeedItem = {
        id: guid || post.link,
        // Text, as the feed gives titles: markup dropped, entities read.
        title: decodeHTML(
            (post.title?.rendered ?? "").replace(/<[^>]*>/g, ""),
        ).trim(),
        link: post.link,
        pubDate: publishedAt(post),
        content: excerpt,
        contentSnippet: snippet(excerpt),
        summary: "",
        ...(image ? { imageUrl: image } : {}),
    }
    return item
}

/**
 * `date_gmt` has no zone: it is UTC. Without it the post is undated, as
 * `date` is the site's local time with no zone to read it in.
 */
function publishedAt(post: RestPost): string {
    return post.date_gmt ? `${post.date_gmt}Z` : ""
}

/** Text of an HTML fragment, as the feed parser makes an item's snippet. */
function snippet(html: string): string {
    const text = html
        .replace(
            /([^\n])<\/?(h|br|p|ul|ol|li|blockquote|section|table|tr|div)(?:.|\n)*?>([^\n])/gm,
            "$1\n$3",
        )
        .replace(/<(?:.|\n)*?>/gm, "")
    return decodeHTML(text).trim()
}

function httpUrl(value: string | undefined): URL | undefined {
    if (!value) return undefined
    try {
        const url = new URL(value)
        return url.protocol === "https:" || url.protocol === "http:"
            ? url
            : undefined
    } catch {
        return undefined
    }
}
