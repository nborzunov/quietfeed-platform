import { z } from "zod"
import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
    type OlderPostsReader,
} from "../../application/feeds/olderPostsReader.js"
import { parsePublicationDate } from "../../domain/posts/post.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    EmptyWordPressAnswer,
    isUnderHome,
    isWordPressGenerator,
    NotWordPressPosts,
    readWordPressPosts,
    WORDPRESS_PAGE_SIZE,
    wordpressPostsEndpoints,
    type WordPressPostsPage,
} from "../wordpress/wordpressPosts.js"
import {
    NotSubstackArchive,
    readSubstackArchive,
    substackArchiveEndpoint,
    type SubstackArchive,
    type SubstackArchivePage,
} from "../substack/substackArchive.js"
import { withFeedPostIds } from "../../application/feeds/feedPostIds.js"
import { createSourceFetch } from "./sourceTransport.js"
import { readRssFeed, type ParsedRssFeed } from "./rssFeed.js"

const REQUEST_TIMEOUT_MS = 15_000
/** How many of the feed's newest polled ids a REST cursor carries. */
const POLLED_IDS = 200
/** Most polled ids a REST cursor carries in all, so it stays small. */
const MAX_POLLED_IDS = 500

/** Where a load continues. Each way of paging a feed's history is one `via`. */
const cursorSchema = z.discriminatedUnion("via", [
    /**
     * The WordPress REST API at `endpoint`, `page` counted from 1. `image` is
     * the feed's artwork; `idsAreLinks` marks an Atom feed, whose Posts
     * polling ids by link.
     */
    z.object({
        via: z.literal("wp-rest"),
        endpoint: z.url({ protocol: /^https?$/ }),
        page: z.number().int().min(2),
        image: z.string().optional(),
        idsAreLinks: z.boolean().optional(),
        /** Polled ids of the posts the feed listed, by `linkKey`. */
        ids: z.record(z.string(), z.string()).optional(),
    }),
    /**
     * The feed with `?paged=page`. `before` is the oldest date read so far;
     * `first` is the id of the feed's newest item and `last` the id that
     * ended the previous page, so a blog that ignores `paged` and serves a
     * page again ends there.
     */
    z.object({
        via: z.literal("wp-paged"),
        page: z.number().int().min(2),
        before: z.iso.datetime(),
        first: z.string(),
        last: z.string(),
    }),
    /**
     * A Substack publication's archive at `endpoint`, after the archive's
     * own cursor `after` (its `nextCursor`: the archive takes no offset).
     * `image` is the feed's artwork.
     */
    z.object({
        via: z.literal("substack"),
        endpoint: z.url({ protocol: /^https?$/ }),
        after: z.string().min(1),
        image: z.string().optional(),
        /** Polled ids of the posts the feed listed, by `linkKey`. */
        ids: z.record(z.string(), z.string()).optional(),
    }),
])
type Cursor = z.infer<typeof cursorSchema>
type RestCursor = Extract<Cursor, { via: "wp-rest" }>
type PagedCursor = Extract<Cursor, { via: "wp-paged" }>
type SubstackCursor = Extract<Cursor, { via: "substack" }>

/**
 * The history of an RSS Source. The first page reads the feed: a feed
 * that already lists its whole history (most podcasts) is complete with it,
 * newest first. A WordPress blog, recognised by the feed's
 * generator or by its REST API answering, goes on through the REST API,
 * 100 posts per page, when the Source is the blog's main post feed;
 * through the feed's `?paged=N` pages when the API is closed or the Source
 * is a category, tag or comments feed. A Substack publication's main feed
 * (a `*.substack.com` host, or the feed's generator on a custom domain)
 * goes on through the publication's archive, 25 posts per page, which
 * gives paywalled posts' public parts as the feed does. Any other feed ends with its first
 * page, and a feed that is gone (404, 410) reads as a last, empty page. Items keep the
 * ids polling gives them: the feed's guid, which the REST API exposes too
 * (the link for an Atom feed), and which is a Substack post's canonical URL.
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
        const page = await this.#readPage(rssLink, cursor, options.signal)
        return { ...page, items: withFeedPostIds(page.items, rssLink) }
    }

    async #readPage(
        rssLink: string,
        cursor: string | undefined,
        job: AbortSignal | undefined,
    ): Promise<OlderPostsPage> {
        if (cursor === undefined) return this.#firstPage(rssLink, job)
        const position = decodeCursor(cursor)
        if (position.via === "wp-rest") return this.#restPage(position, job)
        if (position.via === "substack")
            return this.#substackPage(position, job)
        return this.#pagedFeed(rssLink, position, job)
    }

    async #firstPage(
        rssLink: string,
        job: AbortSignal | undefined,
    ): Promise<OlderPostsPage> {
        let feed: ParsedRssFeed
        try {
            feed = await readRssFeed(
                this.fetchSource,
                rssLink,
                requestSignal(job),
            )
        } catch (error) {
            // A feed that is gone (404, 410) has nothing older to load.
            if (gone(error)) return { items: [] }
            throw error
        }
        const archive = substackArchiveEndpoint(rssLink, feed.generator)
        if (archive) {
            const page = await this.#firstArchivePage(archive, feed, job)
            if (page) return page
        }
        const wordpress = isWordPressGenerator(feed.generator)
        // The REST API leaves out an episode's audio, which `?paged=` has.
        const endpoints =
            feed.feed.kind === "podcast"
                ? []
                : wordpressPostsEndpoints(feed.siteLink, rssLink, wordpress)
        for (const endpoint of endpoints) {
            const page = await this.#probe(endpoint, feed, job)
            if (page) {
                const ids = polledIds(feed)
                return restPage(withPolledIds(page, ids), {
                    via: "wp-rest",
                    endpoint,
                    page: 1,
                    ...(feed.feedImage ? { image: feed.feedImage } : {}),
                    ...(feed.idsAreLinks ? { idsAreLinks: true } : {}),
                    ...(Object.keys(ids).length > 0 ? { ids } : {}),
                })
            }
        }
        const items = newestFirst(feed.feed.items)
        if (!wordpress || items.length === 0) return { items }
        return pagedFeedPage(items, { page: 2, first: items[0]!.id })
    }

    /**
     * The REST API's first page, or undefined when the blog has none there
     * (no WordPress, the API turned off or private, or no posts through it,
     * as when episodes are another post type) or it fails (a firewall or a
     * rate limit in front of `/wp-json/` may never let it through): a
     * WordPress feed then pages by `?paged=`, which loads the same history.
     */
    async #probe(
        endpoint: string,
        feed: ParsedRssFeed,
        job: AbortSignal | undefined,
    ): Promise<WordPressPostsPage | undefined> {
        try {
            const page = await readWordPressPosts(
                this.fetchSource,
                endpoint,
                1,
                {
                    ...(feed.feedImage ? { feedImage: feed.feedImage } : {}),
                    idsAreLinks: feed.idsAreLinks,
                    signal: requestSignal(job),
                },
            )
            return page.items.length > 0 && isUnderHome(endpoint, page.items)
                ? page
                : undefined
        } catch (error) {
            if (job?.aborted) throw error
            return undefined
        }
    }

    /**
     * The archive's first page, or undefined when the publication has no
     * archive there (404, 410; or, on a custom domain recognised only by
     * the feed's generator, an answer that is no archive page, as the
     * WordPress REST check falls back): the feed's items are then all there
     * is. Any other failure (a 5xx, a rate limit, a 401/403 challenge, a
     * cut-off answer; on `*.substack.com` an answer that is no archive page,
     * as Substack surely serves one there) goes through the job's retries
     * and the load's failed handling. Posts the feed listed keep the ids
     * polling gave them, as on REST pages.
     */
    async #firstArchivePage(
        { endpoint, byHost }: SubstackArchive,
        feed: ParsedRssFeed,
        job: AbortSignal | undefined,
    ): Promise<OlderPostsPage | undefined> {
        let page: SubstackArchivePage
        try {
            page = await readSubstackArchive(
                this.fetchSource,
                endpoint,
                undefined,
                {
                    ...(feed.feedImage ? { feedImage: feed.feedImage } : {}),
                    signal: requestSignal(job),
                },
            )
        } catch (error) {
            if (gone(error)) return undefined
            if (!byHost && error instanceof NotSubstackArchive) return undefined
            throw error
        }
        const ids = polledIds(feed)
        return archivePage(withPolledIds(page, ids), {
            endpoint,
            ...(feed.feedImage ? { image: feed.feedImage } : {}),
            ...(Object.keys(ids).length > 0 ? { ids } : {}),
        })
    }

    async #substackPage(
        cursor: SubstackCursor,
        job: AbortSignal | undefined,
    ): Promise<OlderPostsPage> {
        try {
            const page = await readSubstackArchive(
                this.fetchSource,
                cursor.endpoint,
                cursor.after,
                {
                    ...(cursor.image ? { feedImage: cursor.image } : {}),
                    signal: requestSignal(job),
                },
            )
            const items = withPolledIds(page, cursor.ids ?? {})
            // An archive answering with the cursor it was given would serve
            // the same page forever.
            if (page.next === cursor.after) return { items: items.items }
            return archivePage(items, cursor)
        } catch (error) {
            // The archive refuses a cursor it cannot read with 400, a
            // publication that is gone answers 404 or 410, and an archive
            // that changed (or a challenge page served with 200) answers with
            // no archive page: as for a REST cursor (`refusedCursor`), the load fails,
            // its daily retry tries the cursor once more, so a challenge
            // that has passed costs a day, then starts again from the feed.
            // A 401 or 403, a rate limit, a 5xx or a cut-off answer goes
            // through the job's retries and keeps the cursor.
            if (
                (error instanceof SourceUnavailable &&
                    [400, 404, 410].includes(error.status ?? 0)) ||
                error instanceof NotSubstackArchive
            )
                throw new InvalidOlderPostsCursor()
            throw error
        }
    }

    async #restPage(
        cursor: RestCursor,
        job: AbortSignal | undefined,
    ): Promise<OlderPostsPage> {
        try {
            const page = await this.#readRest(cursor, cursor.page, job)
            return restPage(withPolledIds(page, cursor.ids ?? {}), cursor)
        } catch (error) {
            // Posts deleted since the last page leave fewer pages: WordPress
            // answers a page past the end with 400. A firewall or a proxy
            // answers 400 too: when page 1 says the page is still there,
            // the 400 goes through the job's retries and the load fails
            // with its note, to be tried again daily from the same cursor.
            if (
                error instanceof SourceUnavailable &&
                error.status === 400 &&
                (await this.#pastEnd(cursor, job))
            )
                return { items: [] }
            throw refusedCursor(error) ? new InvalidOlderPostsCursor() : error
        }
    }

    /**
     * The blog has no `cursor.page` now: page 1's X-WP-TotalPages says it
     * has fewer pages, or, without that header, the 400 is taken as
     * WordPress's own answer past the end. A failure reading page 1 goes
     * through the job's retries, or refuses the cursor, as a page would.
     */
    async #pastEnd(
        cursor: RestCursor,
        job: AbortSignal | undefined,
    ): Promise<boolean> {
        let first: WordPressPostsPage
        try {
            first = await this.#readRest(cursor, 1, job)
        } catch (error) {
            throw refusedCursor(error) ? new InvalidOlderPostsCursor() : error
        }
        return first.totalPages === undefined || cursor.page > first.totalPages
    }

    #readRest(
        cursor: RestCursor,
        page: number,
        job: AbortSignal | undefined,
    ): Promise<WordPressPostsPage> {
        return readWordPressPosts(this.fetchSource, cursor.endpoint, page, {
            ...(cursor.image ? { feedImage: cursor.image } : {}),
            ...(cursor.idsAreLinks ? { idsAreLinks: true } : {}),
            signal: requestSignal(job),
        })
    }

    async #pagedFeed(
        rssLink: string,
        cursor: PagedCursor,
        job: AbortSignal | undefined,
    ): Promise<OlderPostsPage> {
        let items: FetchedFeedItem[]
        try {
            const feed = await readRssFeed(
                this.fetchSource,
                pagedUrl(rssLink, cursor.page),
                requestSignal(job),
            )
            items = newestFirst(feed.feed.items)
        } catch (error) {
            // WordPress answers a page past the last with 404.
            if (gone(error)) return { items: [] }
            throw error
        }
        // The end, or a blog serving its first page (or the last page) again.
        if (
            items.length === 0 ||
            items[0]!.id === cursor.first ||
            items.at(-1)!.id === cursor.last
        )
            return { items: [] }
        // Posts published since the load began push older ones onto later
        // pages, so a page may repeat a few Posts (stored once) or, after a
        // long pause, only newer ones: those are skipped, not the end.
        // Posts as old as `before` are kept, as posts may share a time,
        // and undated ones, as on the first page.
        const before = new Date(cursor.before).getTime()
        const older = items.filter((item) => {
            const at = publishedAt(item)
            return at === undefined || at <= before
        })
        return pagedFeedPage(older, {
            page: cursor.page + 1,
            first: cursor.first,
            last: items.at(-1)!.id,
            before: cursor.before,
        })
    }
}

/**
 * The id polling gave the items the feed lists, by `linkKey`: on every REST
 * or Substack archive page such a post keeps that id, whatever it was (its guid as the feed
 * wrote it, or its link), so it is not stored twice. The cursor carries the
 * POLLED_IDS newest items and, after them, items polling ided by link, up
 * to MAX_POLLED_IDS in all; link-ided items past that (a feed listing
 * hundreds without guids, not a WordPress feed's way) get their REST ids
 * and may be stored twice.
 */
function polledIds(feed: ParsedRssFeed): Record<string, string> {
    const ids: Record<string, string> = {}
    // The newest items (a guid written differently from the API's), which
    // overlap the REST pages near the start, and further items polling ided
    // by their link (no guid the API could match), up to MAX_POLLED_IDS in
    // all, so the cursor that carries them stays small.
    let count = 0
    newestFirst(feed.feed.items).forEach((item, index) => {
        if (!item.link || count >= MAX_POLLED_IDS) return
        if (index >= POLLED_IDS && linkKey(item.id) !== linkKey(item.link))
            return
        const key = linkKey(item.link)
        if (!Object.hasOwn(ids, key)) count++
        ids[key] = item.id
    })
    return ids
}

/** Posts the feed listed keep the id polling gave them. */
function withPolledIds<Page extends { items: FetchedFeedItem[] }>(
    page: Page,
    ids: Record<string, string>,
): Page {
    if (Object.keys(ids).length === 0) return page
    return {
        ...page,
        items: page.items.map((item) => {
            const key = linkKey(item.link)
            return Object.hasOwn(ids, key) ? { ...item, id: ids[key]! } : item
        }),
    }
}

/** A link as the same page: host without www, path without its last slash, no tracking keys. */
function linkKey(link: string): string {
    try {
        const url = new URL(link.trim())
        for (const key of [...url.searchParams.keys()])
            if (key.startsWith("utm_")) url.searchParams.delete(key)
        const query = url.searchParams.toString()
        return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}${query ? `?${query}` : ""}`
    } catch {
        return link.trim()
    }
}

/** An archive page; the archive's `nextCursor` is where the next one starts. */
function archivePage(
    page: SubstackArchivePage,
    at: { endpoint: string; image?: string; ids?: Record<string, string> },
): OlderPostsPage {
    if (page.next === undefined) return { items: page.items }
    return {
        items: page.items,
        next: encodeCursor({
            via: "substack",
            endpoint: at.endpoint,
            after: page.next,
            ...(at.image ? { image: at.image } : {}),
            ...(at.ids ? { ids: at.ids } : {}),
        }),
    }
}

function restPage(page: WordPressPostsPage, at: RestCursor): OlderPostsPage {
    const more =
        page.items.length > 0 &&
        (page.totalPages !== undefined
            ? at.page < page.totalPages
            : page.items.length >= WORDPRESS_PAGE_SIZE)
    if (!more) return { items: page.items }
    return {
        items: page.items,
        next: encodeCursor({ ...at, page: at.page + 1 }),
    }
}

/**
 * A page of the feed; the next one continues before its oldest item, or
 * before the previous `before` when this page had nothing older.
 */
function pagedFeedPage(
    items: FetchedFeedItem[],
    next: { page: number; first: string; last?: string; before?: string },
): OlderPostsPage {
    const dates = items
        .map(publishedAt)
        .filter((date): date is number => date !== undefined)
    const before =
        dates.length > 0
            ? new Date(Math.min(...dates)).toISOString()
            : next.before
    if (before === undefined) return { items }
    return {
        items,
        next: encodeCursor({
            via: "wp-paged",
            page: next.page,
            before,
            first: next.first,
            last: next.last ?? items.at(-1)?.id ?? next.first,
        }),
    }
}

/**
 * Items newest first, as every page of older Posts is: a feed may list its
 * items oldest first. Undated items keep
 * their place after the dated ones.
 */
function newestFirst(items: FetchedFeedItem[]): FetchedFeedItem[] {
    const dated = items.filter((item) => publishedAt(item) !== undefined)
    const undated = items.filter((item) => publishedAt(item) === undefined)
    return [
        ...dated.toSorted((a, b) => publishedAt(b)! - publishedAt(a)!),
        ...undated,
    ]
}

function pagedUrl(rssLink: string, page: number): string {
    const url = new URL(rssLink)
    url.searchParams.set("paged", String(page))
    return url.toString()
}

function publishedAt(item: FetchedFeedItem): number | undefined {
    return parsePublicationDate(item.pubDate)?.getTime()
}

/**
 * The API refuses a stored cursor (401, 403, 404, 410) or no longer answers
 * with posts (an HTML page, an empty answer). The load fails; its daily
 * retry reads the cursor once more, so a challenge that has passed costs a
 * day, and when that fails too the retry after it starts again from the
 * feed (`SourceHistory.failFromStart`), whose REST check decides again how
 * to page. A 5xx, a rate limit or a cut-off answer is not a refusal: it
 * goes through the job's retries.
 */
function refusedCursor(error: unknown): boolean {
    return (
        (error instanceof SourceUnavailable &&
            [401, 403, 404, 410].includes(error.status ?? 0)) ||
        error instanceof NotWordPressPosts ||
        error instanceof EmptyWordPressAnswer
    )
}

/** The provider says the feed (or the page) is not there: 404 or 410. */
function gone(error: unknown): boolean {
    return error instanceof SourceUnavailable && error.removed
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
