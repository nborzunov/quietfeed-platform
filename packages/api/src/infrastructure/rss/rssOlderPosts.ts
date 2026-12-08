import { z } from "zod"
import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
    type OlderPostsReader,
} from "../../application/feeds/olderPostsReader.js"
import { parsePublicationDate } from "../../domain/posts/post.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { InvalidRawRssLink } from "../../domain/sources/source.js"
import {
    isWordPressGenerator,
    NotWordPressPosts,
    readWordPressPosts,
    WORDPRESS_PAGE_SIZE,
    wordpressPostsEndpoints,
    type WordPressPostsPage,
} from "../wordpress/wordpressPosts.js"
import { createSourceFetch } from "./sourceTransport.js"
import { readRssFeed } from "./rssFeed.js"

const REQUEST_TIMEOUT_MS = 15_000

/**
 * Where a load continues. Each way of paging a feed's history is one `via`;
 * a Substack archive adds its own.
 */
const cursorSchema = z.discriminatedUnion("via", [
    /** The WordPress REST API at `endpoint`, `page` counted from 1. */
    z.object({
        via: z.literal("wp-rest"),
        endpoint: z.url({ protocol: /^https?$/ }),
        page: z.number().int().min(2),
        image: z.string().optional(),
    }),
    /**
     * The feed with `?paged=page`. `before` is the oldest date read so far: a
     * page with nothing older is the end, which also stops a blog that
     * ignores `paged` and serves its first page again.
     */
    z.object({
        via: z.literal("wp-paged"),
        page: z.number().int().min(2),
        before: z.iso.datetime(),
    }),
])
type Cursor = z.infer<typeof cursorSchema>

/**
 * The history of an RSS Source. The first page reads the feed: a feed
 * that already lists its whole history (most podcasts) is complete with it.
 * A WordPress blog, recognised by the feed's generator or by its REST API
 * answering, goes on through the REST API, 100 posts per page, or through
 * the feed's `?paged=N` pages when the API is closed. Any other feed ends
 * with its first page. Items keep the ids polling gives them: the feed's
 * guid, which the REST API exposes too.
 */
export class RssOlderPosts implements OlderPostsReader {
    constructor(
        private readonly fetchSource: typeof fetch = createSourceFetch(),
    ) {}

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        const job = options.signal
        if (cursor === undefined) return this.#firstPage(rssLink, job)
        const position = decodeCursor(cursor)
        if (position.via === "wp-rest") return this.#restPage(position, job)
        return this.#pagedFeed(rssLink, position, job)
    }

    async #firstPage(
        rssLink: string,
        job: AbortSignal | undefined,
    ): Promise<OlderPostsPage> {
        const feed = await readRssFeed(
            this.fetchSource,
            rssLink,
            requestSignal(job),
        )
        const wordpress = isWordPressGenerator(feed.generator)
        for (const endpoint of wordpressPostsEndpoints(
            feed.siteLink,
            rssLink,
            wordpress,
        )) {
            const page = await this.#probe(endpoint, job, wordpress)
            if (page)
                return restPage(page, {
                    endpoint,
                    page: 1,
                    ...(feed.feedImage ? { image: feed.feedImage } : {}),
                })
        }
        const items = feed.feed.items
        if (!wordpress) return { items }
        return pagedFeedPage(items, 2)
    }

    /**
     * The REST API's first page, or undefined when the blog has none there
     * (no WordPress, the API turned off or private). When the feed says it
     * is WordPress, a failure that may pass (a 5xx, a rate limit, a network
     * error) is thrown so the page is tried again; for any other feed it
     * only means the API is not there.
     */
    async #probe(
        endpoint: string,
        job: AbortSignal | undefined,
        wordpress: boolean,
    ): Promise<WordPressPostsPage | undefined> {
        try {
            return await readWordPressPosts(this.fetchSource, endpoint, 1, {
                signal: requestSignal(job),
            })
        } catch (error) {
            if (job?.aborted) throw error
            if (wordpress && passing(error)) throw error
            return undefined
        }
    }

    async #restPage(
        cursor: Extract<Cursor, { via: "wp-rest" }>,
        job: AbortSignal | undefined,
    ): Promise<OlderPostsPage> {
        try {
            const page = await readWordPressPosts(
                this.fetchSource,
                cursor.endpoint,
                cursor.page,
                {
                    ...(cursor.image ? { feedImage: cursor.image } : {}),
                    signal: requestSignal(job),
                },
            )
            return restPage(page, cursor)
        } catch (error) {
            // Posts deleted since the last page leave fewer pages: WordPress
            // answers a page past the end with 400.
            if (error instanceof SourceUnavailable && error.status === 400)
                return { items: [] }
            throw error
        }
    }

    async #pagedFeed(
        rssLink: string,
        cursor: Extract<Cursor, { via: "wp-paged" }>,
        job: AbortSignal | undefined,
    ): Promise<OlderPostsPage> {
        let items: FetchedFeedItem[]
        try {
            const feed = await readRssFeed(
                this.fetchSource,
                pagedUrl(rssLink, cursor.page),
                requestSignal(job),
            )
            items = feed.feed.items
        } catch (error) {
            // WordPress answers a page past the last with 404.
            if (error instanceof SourceUnavailable && error.status === 404)
                return { items: [] }
            throw error
        }
        const before = new Date(cursor.before).getTime()
        const older = items.filter(
            (item) => (publishedAt(item) ?? Infinity) < before,
        )
        if (older.length === 0) return { items: [] }
        return pagedFeedPage(older, cursor.page + 1)
    }
}

function restPage(
    page: WordPressPostsPage,
    at: { endpoint: string; page: number; image?: string },
): OlderPostsPage {
    const more =
        page.items.length > 0 &&
        (page.totalPages !== undefined
            ? at.page < page.totalPages
            : page.items.length >= WORDPRESS_PAGE_SIZE)
    if (!more) return { items: page.items }
    return {
        items: page.items,
        next: encodeCursor({
            via: "wp-rest",
            endpoint: at.endpoint,
            page: at.page + 1,
            ...(at.image ? { image: at.image } : {}),
        }),
    }
}

/** A page of the feed; the next one continues before its oldest item. */
function pagedFeedPage(
    items: FetchedFeedItem[],
    nextPage: number,
): OlderPostsPage {
    const dates = items
        .map(publishedAt)
        .filter((date): date is number => date !== undefined)
    if (dates.length === 0) return { items }
    return {
        items,
        next: encodeCursor({
            via: "wp-paged",
            page: nextPage,
            before: new Date(Math.min(...dates)).toISOString(),
        }),
    }
}

function pagedUrl(rssLink: string, page: number): string {
    const url = new URL(rssLink)
    url.searchParams.set("paged", String(page))
    return url.toString()
}

function publishedAt(item: FetchedFeedItem): number | undefined {
    return parsePublicationDate(item.pubDate)?.getTime()
}

/** A failure that may pass if the page is tried again later. */
function passing(error: unknown): boolean {
    if (error instanceof NotWordPressPosts) return false
    if (error instanceof InvalidRawRssLink) return false
    if (error instanceof SourceUnavailable)
        return (
            error.status === undefined ||
            error.status === 429 ||
            error.status >= 500
        )
    return true
}

/** The job's signal, with the transport's timeout for each request. */
function requestSignal(job: AbortSignal | undefined): AbortSignal {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    return job ? AbortSignal.any([job, timeout]) : timeout
}

function encodeCursor(cursor: Cursor): string {
    return JSON.stringify(cursor)
}

function decodeCursor(cursor: string): Cursor {
    let value: unknown
    try {
        value = JSON.parse(cursor)
    } catch {
        throw new InvalidOlderPostsCursor()
    }
    const parsed = cursorSchema.safeParse(value)
    if (!parsed.success) throw new InvalidOlderPostsCursor()
    return parsed.data
}
