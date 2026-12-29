/**
 * Test support: replays the RSS, WordPress and Substack responses recorded by
 * `infrastructure/rss/recordResponses.ts`, through the real Source transport.
 */
import { readFileSync } from "node:fs"
import { createSourceFetch } from "../../infrastructure/rss/sourceTransport.js"

export const WORDPRESS_FEED = "https://wordpress.org/news/feed/"
export const WORDPRESS_POSTS = "https://wordpress.org/news/wp-json/wp/v2/posts"
export const BLOG_FEED = "https://blog.rust-lang.org/feed.xml"
export const PODCAST_FEED = "https://www.relay.fm/cortex/feed"
export const SUBSTACK_FEED = "https://simonw.substack.com/feed"
export const SUBSTACK_ARCHIVE = "https://simonw.substack.com/api/v1/archive"
export const SUBSTACK_DOMAIN_FEED = "https://www.slowboring.com/feed"
export const SUBSTACK_DOMAIN_ARCHIVE =
    "https://www.slowboring.com/api/v1/archive"
/** Reads some of its articles aloud. */
export const SUBSTACK_VOICEOVERS =
    "https://heathercoxrichardson.substack.com/feed"
/** Most of its newest articles have audio. */
export const SUBSTACK_MOSTLY_AUDIO = "https://www.dwarkesh.com/feed"

const directory = new URL(
    "../../infrastructure/rss/responses/",
    import.meta.url,
)

type Recorded = {
    status: number
    headers: Record<string, string>
    file?: string
}

const manifest = JSON.parse(
    readFileSync(new URL("recorded.json", directory), "utf8"),
) as Record<string, Recorded>

export function recordedText(file: string): string {
    return readFileSync(new URL(file, directory), "utf8")
}

export function recordedJson<T = unknown>(file: string): T {
    return JSON.parse(recordedText(file)) as T
}

export type Reply = {
    status?: number
    body?: string
    headers?: Record<string, string>
}

/** A request's URL without the REST API's `_fields`, which tests leave out. */
function key(url: URL): string {
    const copy = new URL(url)
    copy.searchParams.delete("_fields")
    return copy.toString()
}

const recorded = new Map(
    Object.entries(manifest).map(([url, entry]) => [key(new URL(url)), entry]),
)

/**
 * A Source transport that answers from the recordings, with `overrides`
 * (by URL, `_fields` left out) in front of them. Records every URL asked.
 */
export function recordedSources(
    overrides: Record<string, Reply> = {},
): typeof fetch & { urls: string[] } {
    const urls: string[] = []
    const replies = new Map(
        Object.entries(overrides).map(([url, reply]) => [
            key(new URL(url)),
            reply,
        ]),
    )
    const fetchPage = async (
        input: string | URL | Request,
        init?: RequestInit,
    ) => {
        init?.signal?.throwIfAborted()
        const url = new URL(input instanceof Request ? input.url : input)
        urls.push(key(url))
        const override = replies.get(key(url))
        if (override)
            return new Response(override.body ?? null, {
                status: override.status ?? 200,
                ...(override.headers ? { headers: override.headers } : {}),
            })
        const entry = recorded.get(key(url))
        if (!entry) throw new Error(`No recorded response for ${key(url)}`)
        return new Response(entry.file ? recordedText(entry.file) : "", {
            status: entry.status,
            headers: entry.headers,
        })
    }
    const transport = createSourceFetch({
        fetchPage: fetchPage as typeof fetch,
        resolveHost: async () => ["93.184.215.14"],
    })
    return Object.assign(transport, { urls })
}

/** `endpoint`'s page as the reader asks for it, `_fields` left out. */
export function postsPage(endpoint: string, page: number): string {
    const url = new URL(endpoint)
    url.searchParams.set("per_page", "100")
    url.searchParams.set("page", String(page))
    return url.toString()
}

/** `endpoint`'s archive page after `after`, as the reader asks for it. */
export function archivePage(endpoint: string, after?: string): string {
    const url = new URL(endpoint)
    url.searchParams.set("sort", "new")
    url.searchParams.set("limit", "25")
    if (after !== undefined) url.searchParams.set("cursor", after)
    return url.toString()
}
