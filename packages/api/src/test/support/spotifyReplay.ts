/** Test support: replays recorded Spotify Web API responses by route. */
import { readFileSync } from "node:fs"

export const SHOW_ID = "5R4tKNUYdD3OfF1bU40aVR"
export const SHOW_LINK = `https://open.spotify.com/show/${SHOW_ID}`
export const CREDENTIALS = {
    clientId: "client-id-under-test",
    clientSecret: "client-secret-never-logged",
    market: "US",
}

export function recorded<T = unknown>(name: string): T {
    return JSON.parse(
        readFileSync(
            new URL(
                `../../infrastructure/spotify/responses/${name}`,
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

export type Call = { route: string; url: URL; init?: RequestInit }

/** `token`, `show`, or `episodes:<offset>`. */
function routeOf(url: URL): string {
    if (url.hostname === "accounts.spotify.com") return "token"
    if (url.pathname.endsWith("/episodes"))
        return `episodes:${url.searchParams.get("offset") ?? "0"}`
    return "show"
}

/**
 * A fetch that answers each route from `routes`; a list answers one reply
 * per call and then repeats its last. Records every call.
 */
export function replay(
    routes: Record<string, Reply | Reply[]>,
): typeof fetch & { calls: Call[] } {
    const calls: Call[] = []
    const served = new Map<string, number>()
    const fetchApi = async (
        input: string | URL | Request,
        init?: RequestInit,
    ) => {
        const url = new URL(input instanceof Request ? input.url : input)
        const route = routeOf(url)
        calls.push({ route, url, ...(init ? { init } : {}) })
        const replies = routes[route]
        if (!replies) throw new Error(`No recorded response for ${route}`)
        const list = Array.isArray(replies) ? replies : [replies]
        const index = served.get(route) ?? 0
        served.set(route, index + 1)
        const reply = list[Math.min(index, list.length - 1)]!
        return new Response(JSON.stringify(reply.body ?? {}), {
            status: reply.status ?? 200,
            headers: {
                "content-type": "application/json",
                ...reply.headers,
            },
        })
    }
    return Object.assign(fetchApi, { calls }) as typeof fetch & {
        calls: Call[]
    }
}

/** The recorded show: a token, the show, and its two pages of episodes. */
export function recordedShow(
    extra: Record<string, Reply | Reply[]> = {},
): typeof fetch & { calls: Call[] } {
    return replay({
        token: { body: recorded("token.json") },
        show: { body: recorded("show.json") },
        "episodes:0": { body: recorded("episodes-page-1.json") },
        "episodes:50": { body: recorded("episodes-page-2.json") },
        ...extra,
    })
}
