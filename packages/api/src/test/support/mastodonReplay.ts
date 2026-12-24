/** Test support: replays recorded Mastodon API responses by host and path. */
import { readFileSync } from "node:fs"
import type { MastodonStatus } from "../../infrastructure/mastodon/mastodonPost.js"
import { createSourceFetch } from "../../infrastructure/rss/sourceTransport.js"

export const HOST = "https://mastodon.social"
export const ACCOUNT_LINK = `${HOST}/api/v1/accounts/13179`

export function recorded<T = unknown>(name: string): T {
    return JSON.parse(
        readFileSync(
            new URL(
                `../../infrastructure/mastodon/responses/${name}`,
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

export const FIRST = recorded<MastodonStatus[]>("statuses-1.json")
export const SECOND = recorded<MastodonStatus[]>("statuses-2.json")

/**
 * The guarded Source transport over recorded replies, by address without
 * query; a page of older statuses is `<address>#<max_id>`. Any other
 * address answers a web page with 404. Records every call.
 */
export function mastodonSources(extra: Record<string, Reply> = {}) {
    const calls: URL[] = []
    const routes: Record<string, Reply> = {
        [`${HOST}/api/v1/accounts/lookup`]: { body: recorded("account.json") },
        [`${HOST}/api/v2/instance`]: { body: recorded("instance.json") },
        [ACCOUNT_LINK]: { body: recorded("account.json") },
        [`${ACCOUNT_LINK}/statuses`]: { body: FIRST },
        [`${ACCOUNT_LINK}/statuses#${FIRST.at(-1)!.id}`]: { body: SECOND },
        [`${ACCOUNT_LINK}/statuses#${SECOND.at(-1)!.id}`]: { body: [] },
        ...extra,
    }
    const fetchSource = createSourceFetch({
        resolveHost: async () => ["8.8.8.8"],
        fetchPage: async (input) => {
            const url = new URL(
                input instanceof Request ? input.url : String(input),
            )
            calls.push(url)
            const page = url.searchParams.get("max_id")
            const reply = routes[
                `${url.origin}${url.pathname}${page ? `#${page}` : ""}`
            ] ?? { status: 404, body: "<html>Not found</html>" }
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
