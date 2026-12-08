import { decodeHTML } from "entities"
import { z } from "zod"
import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import { imageFromHtml } from "../rss/rssFeed.js"

/** Posts per REST API page: the most WordPress serves in one. */
export const WORDPRESS_PAGE_SIZE = 100

/** Only what a Post needs, so a page of 100 stays small. */
const FIELDS = "id,guid,link,date,date_gmt,title,excerpt"

const restPost = z.object({
    guid: z.object({ rendered: z.string() }).optional(),
    link: z.string(),
    date: z.string().nullish(),
    date_gmt: z.string().nullish(),
    title: z.object({ rendered: z.string() }).optional(),
    excerpt: z.object({ rendered: z.string() }).optional(),
})
type RestPost = z.infer<typeof restPost>
const restPosts = z.array(restPost)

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
 * main post feed (`<home>/feed/`, `/feed/atom/`, `?feed=rss2`), since the
 * API's posts are not a category, tag or comments feed's items, nor a
 * podcast's hosted elsewhere that links to a WordPress site. A WordPress
 * feed links to the blog's home (a blog installed in a folder has its API
 * there), so the API is under it: at `/wp-json/`, or, without pretty links,
 * at `?rest_route=`, tried only for a feed that says it is WordPress.
 */
export function wordpressPostsEndpoints(
    siteLink: string | undefined,
    rssLink: string,
    wordpress: boolean,
): string[] {
    const site = httpUrl(siteLink)
    const feed = httpUrl(rssLink)
    if (!site || !feed || !isMainFeed(feed, site)) return []
    const home = `${site.origin}${trimSlashes(site.pathname)}`
    return [
        `${home}/wp-json/wp/v2/posts`,
        ...(wordpress ? [`${home}/?rest_route=/wp/v2/posts`] : []),
    ]
}

const FEED_TYPES = new Set(["rss2", "rss", "atom", "rdf"])

/** `feed` is the post feed of the blog at `site`, not one of its sub-feeds. */
function isMainFeed(feed: URL, site: URL): boolean {
    const host = (url: URL) => url.hostname.replace(/^www\./, "")
    if (host(feed) !== host(site)) return false
    const home = trimSlashes(site.pathname)
    const path = trimSlashes(feed.pathname)
    const query = [...feed.searchParams.keys()]
    if (query.length === 0)
        return (
            path === `${home}/feed` ||
            [...FEED_TYPES].some((type) => path === `${home}/feed/${type}`)
        )
    return (
        path === home &&
        query.length === 1 &&
        FEED_TYPES.has(feed.searchParams.get("feed") ?? "")
    )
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
    let body: unknown
    try {
        body = await response.json()
    } catch (error) {
        if (options.signal?.aborted) throw error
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
        title: decodeHTML(post.title?.rendered ?? ""),
        link: post.link,
        pubDate: publishedAt(post),
        content: excerpt,
        contentSnippet: snippet(excerpt),
        summary: "",
        ...(image ? { imageUrl: image } : {}),
    }
    return item
}

/** `date_gmt` has no zone: it is UTC. */
function publishedAt(post: RestPost): string {
    if (post.date_gmt) return `${post.date_gmt}Z`
    return post.date ?? ""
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
