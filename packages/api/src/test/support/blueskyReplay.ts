/** Test support: replays recorded Bluesky public API responses. */
import { readFileSync } from "node:fs"
import type { BlueskyFeedItem } from "../../infrastructure/bluesky/blueskyPost.js"
import { createSourceFetch } from "../../infrastructure/rss/sourceTransport.js"

export const DID = "did:plc:z72i7hdynmk6r22z27h6tvur"
export const ACCOUNT_LINK = `https://bsky.app/profile/${DID}`

export type RecordedFeed = { feed: BlueskyFeedItem[]; cursor?: string }

export function recorded<T = unknown>(name: string): T {
    return JSON.parse(
        readFileSync(
            new URL(
                `../../infrastructure/bluesky/responses/${name}`,
                import.meta.url,
            ),
            "utf8",
        ),
    ) as T
}

export type Reply = {
    status?: number
    body?: unknown
    headers?: Record<string, string>
}

export const FIRST = recorded<RecordedFeed>("author-feed-1.json")
export const SECOND = recorded<RecordedFeed>("author-feed-2.json")

/**
 * The guarded Source transport over recorded replies: `profile`, `feed` (the
 * first page) and `feed:<cursor>`. By default the account has three pages,
 * the last one empty. Records every call.
 */
export function blueskySources(extra: Record<string, Reply> = {}) {
    const calls: URL[] = []
    const routes: Record<string, Reply> = {
        profile: { body: recorded("profile.json") },
        feed: { body: FIRST },
        [`feed:${FIRST.cursor}`]: { body: SECOND },
        [`feed:${SECOND.cursor}`]: { body: { feed: [] } },
        ...extra,
    }
    const fetchSource = createSourceFetch({
        resolveHost: async () => ["8.8.8.8"],
        fetchPage: async (input) => {
            const url = new URL(
                input instanceof Request ? input.url : String(input),
            )
            calls.push(url)
            const cursor = url.searchParams.get("cursor")
            const route = url.pathname.endsWith("getProfile")
                ? "profile"
                : cursor
                  ? `feed:${cursor}`
                  : "feed"
            const reply = routes[route]
            if (!reply) throw new TypeError(`No recorded reply for ${route}`)
            return new Response(
                typeof reply.body === "string"
                    ? reply.body
                    : JSON.stringify(reply.body ?? {}),
                { status: reply.status ?? 200, headers: reply.headers },
            )
        },
    })
    return Object.assign(fetchSource, { calls })
}
