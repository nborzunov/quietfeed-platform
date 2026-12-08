import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"

export const SPOTIFY_API_BASE = "https://api.spotify.com/v1"
export const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token"
/** The most episodes the episodes endpoint returns per page. */
export const SPOTIFY_PAGE_SIZE = 50
/** A token is renewed this long before Spotify says it expires. */
const TOKEN_MARGIN_MS = 60_000
const TIMEOUT_MS = 15_000

/** The owner's Spotify app, for the client credentials flow. */
export interface SpotifyCredentials {
    clientId: string
    clientSecret: string
    /** ISO 3166-1 alpha-2 country the catalog is read in; Spotify needs one for an app token. */
    market: string
}

/**
 * The Web API refused or failed (rate limit, bad credentials, 5xx, network).
 * A `SourceUnavailable`, so polling backs off until `retryAt` (from
 * `Retry-After`) like any provider failure, and an older-Posts page job
 * retries it with its backoff. The message never holds a secret or token.
 */
export class SpotifyApiError extends SourceUnavailable {
    constructor(
        readonly status: number,
        reason: string,
        retryAt?: number,
    ) {
        super(`Spotify Web API ${status} ${reason}`, retryAt)
        this.name = "SpotifyApiError"
    }
}

export type SpotifyImage = { url?: string; width?: number | null }

/** A simplified episode, as the show episodes endpoint lists it. */
export type SpotifyEpisode = {
    id?: string
    name?: string
    description?: string
    release_date?: string
    release_date_precision?: string
    images?: SpotifyImage[]
}

export type SpotifyEpisodePage = {
    offset?: number
    limit?: number
    next?: string | null
    total?: number
    /** Spotify lists `null` for an episode it cannot return in the market. */
    items?: (SpotifyEpisode | null)[]
}

export type SpotifyShow = { name?: string; images?: SpotifyImage[] }

type Token = { value: string; expiresAt: number }

type TokenResponse = { access_token?: string; expires_in?: number }

/**
 * The Spotify Web API with the owner's app token (client credentials flow).
 * One token serves polling and older Posts and is reused until a minute
 * before it expires; concurrent calls share one token request. A 401 renews
 * the token once.
 */
export class SpotifyApi {
    #token: Token | undefined
    #pending: Promise<Token> | undefined

    constructor(
        private readonly credentials: SpotifyCredentials,
        private readonly fetchApi: typeof fetch = fetch,
        private readonly now: () => number = Date.now,
    ) {}

    /** The show's name and artwork; undefined when Spotify has no such show. */
    show(
        showId: string,
        signal?: AbortSignal,
    ): Promise<SpotifyShow | undefined> {
        return this.#get<SpotifyShow>(`shows/${showId}`, {}, signal)
    }

    /** One page of the show's episodes, newest first; undefined when Spotify has no such show. */
    episodes(
        showId: string,
        offset: number,
        signal?: AbortSignal,
    ): Promise<SpotifyEpisodePage | undefined> {
        return this.#get<SpotifyEpisodePage>(
            `shows/${showId}/episodes`,
            { limit: String(SPOTIFY_PAGE_SIZE), offset: String(offset) },
            signal,
        )
    }

    async #get<T>(
        path: string,
        query: Record<string, string>,
        signal: AbortSignal | undefined,
    ): Promise<T | undefined> {
        const url = new URL(`${SPOTIFY_API_BASE}/${path}`)
        for (const [name, value] of Object.entries(query))
            url.searchParams.set(name, value)
        url.searchParams.set("market", this.credentials.market)
        for (let renewed = false; ; renewed = true) {
            const token = await this.#currentToken(signal)
            const response = await this.#send(
                url,
                {
                    headers: {
                        accept: "application/json",
                        authorization: `Bearer ${token.value}`,
                    },
                },
                signal,
            )
            if (response.ok) return (await response.json()) as T
            await response.body?.cancel()
            if (response.status === 404) return undefined
            if (response.status === 401 && !renewed) {
                // Revoked or expired early: forget it and ask once more.
                if (this.#token === token) this.#token = undefined
                continue
            }
            throw failure(response, this.now())
        }
    }

    #currentToken(signal: AbortSignal | undefined): Promise<Token> {
        if (this.#token && this.#token.expiresAt > this.now())
            return Promise.resolve(this.#token)
        this.#pending ??= this.#requestToken(signal).finally(() => {
            this.#pending = undefined
        })
        return this.#pending
    }

    async #requestToken(signal: AbortSignal | undefined): Promise<Token> {
        const basic = Buffer.from(
            `${this.credentials.clientId}:${this.credentials.clientSecret}`,
        ).toString("base64")
        const response = await this.#send(
            SPOTIFY_TOKEN_URL,
            {
                method: "POST",
                headers: {
                    accept: "application/json",
                    authorization: `Basic ${basic}`,
                    "content-type": "application/x-www-form-urlencoded",
                },
                body: "grant_type=client_credentials",
            },
            signal,
        )
        if (!response.ok) {
            await response.body?.cancel()
            throw failure(response, this.now(), "token")
        }
        const body = (await response.json()) as TokenResponse
        if (typeof body.access_token !== "string" || body.access_token === "")
            throw new SpotifyApiError(response.status, "token")
        const lifetimeMs =
            typeof body.expires_in === "number" ? body.expires_in * 1000 : 0
        const token = {
            value: body.access_token,
            expiresAt: this.now() + lifetimeMs - TOKEN_MARGIN_MS,
        }
        this.#token = token
        return token
    }

    async #send(
        url: URL | string,
        init: RequestInit,
        signal: AbortSignal | undefined,
    ): Promise<Response> {
        try {
            return await this.fetchApi(url, {
                ...init,
                signal: signal
                    ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])
                    : AbortSignal.timeout(TIMEOUT_MS),
            })
        } catch {
            // Shutting down: not a provider failure, so it uses no attempt's verdict.
            if (signal?.aborted)
                throw signal.reason ?? new DOMException("Aborted", "AbortError")
            // Never pass the fetch error on: its request holds the credentials.
            throw new SpotifyApiError(0, "network")
        }
    }
}

function failure(
    response: Response,
    now: number,
    reason = response.status === 429 ? "rate limited" : "error",
): SpotifyApiError {
    return new SpotifyApiError(
        response.status,
        reason,
        retryAt(response.headers.get("retry-after"), now),
    )
}

/** `Retry-After` as seconds or an HTTP date. */
function retryAt(value: string | null, now: number): number | undefined {
    if (!value) return undefined
    const at = /^\d+$/.test(value.trim())
        ? now + Number(value.trim()) * 1000
        : Date.parse(value)
    return Number.isFinite(at) ? at : undefined
}
