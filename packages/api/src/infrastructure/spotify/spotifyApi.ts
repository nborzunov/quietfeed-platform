import {
    apiFault,
    type FailureFault,
    type FailureReason,
    LONGEST_WAIT_MS,
    SourceUnavailable,
} from "../../domain/sources/refreshPolicy.js"

export const SPOTIFY_API_BASE = "https://api.spotify.com/v1"
export const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token"
/** The most episodes the episodes endpoint returns per page. */
export const SPOTIFY_PAGE_SIZE = 50
/** A token is renewed this long before Spotify says it expires. */
const TOKEN_MARGIN_MS = 60_000
const TIMEOUT_MS = 15_000
/** Spotify's app tokens last an hour; used when a token response omits it. */
const DEFAULT_TOKEN_LIFETIME_MS = 3_600_000
/** How long refused credentials are not asked again. */
const TOKEN_REFUSAL_MS = 60_000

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
        readonly reason: string,
        retryAt?: number,
    ) {
        super(`Spotify Web API ${status} ${reason}`, retryAt)
        this.name = "SpotifyApiError"
    }

    override get fault(): FailureFault {
        // A token is about our app, whatever the answer.
        return this.reason === "token" ? "ours" : apiFault(this.status)
    }

    override get failureReason(): FailureReason {
        if (this.status === 429) return "rate-limited"
        return this.fault === "ours" ? "ours" : super.failureReason
    }

    /** Spotify refused the owner's app credentials (wrong or rotated secret). */
    get credentialsRefused(): boolean {
        return (
            this.reason === "token" &&
            (this.status === 400 || this.status === 401)
        )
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
    duration_ms?: number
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
    #refused: { error: SpotifyApiError; until: number } | undefined

    constructor(
        private readonly credentials: SpotifyCredentials,
        private readonly fetchApi: typeof fetch = fetch,
        private readonly now: () => number = Date.now,
        private readonly log?: { error(message: string): void },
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
            // A caller that has left starts no token request.
            if (signal?.aborted) throw abortReason(signal)
            const token = await untilAborted(this.#currentToken(), signal)
            const reply = await this.#send(
                url,
                {
                    headers: {
                        accept: "application/json",
                        authorization: `Bearer ${token.value}`,
                    },
                },
                signal,
            )
            if (reply.ok) return reply.body as T
            if (reply.status === 404) return undefined
            if (reply.status === 401 && !renewed) {
                // Revoked or expired early: forget it and ask once more.
                if (this.#token === token) this.#token = undefined
                continue
            }
            throw reply.failure
        }
    }

    /**
     * The current token, or one shared request for a new one. The request
     * follows no caller's signal, so one caller's abort never fails another;
     * a token refusal is remembered for a minute, so wrong credentials do not
     * ask again on every call.
     */
    #currentToken(): Promise<Token> {
        if (this.#token && this.#token.expiresAt > this.now())
            return Promise.resolve(this.#token)
        if (this.#refused && this.#refused.until > this.now())
            return Promise.reject(this.#refused.error)
        this.#pending ??= this.#requestToken().finally(() => {
            this.#pending = undefined
        })
        return this.#pending
    }

    async #requestToken(): Promise<Token> {
        const basic = Buffer.from(
            `${this.credentials.clientId}:${this.credentials.clientSecret}`,
        ).toString("base64")
        const reply = await this.#send(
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
            undefined,
            "token",
        )
        if (!reply.ok) {
            if (reply.status === 400 || reply.status === 401) {
                if (!this.#refused)
                    this.log?.error(
                        "Spotify refused SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET: shows are polled from their web page and load no older Posts until they are fixed",
                    )
                this.#refused = {
                    error: reply.failure,
                    until: this.now() + TOKEN_REFUSAL_MS,
                }
            }
            throw reply.failure
        }
        const body = reply.body as TokenResponse | undefined
        if (typeof body?.access_token !== "string" || body.access_token === "")
            throw new SpotifyApiError(reply.status, "token")
        const lifetimeMs =
            typeof body.expires_in === "number" && body.expires_in > 0
                ? body.expires_in * 1000
                : DEFAULT_TOKEN_LIFETIME_MS
        const token = {
            value: body.access_token,
            // Renewed a minute early, or halfway through a short lifetime.
            expiresAt:
                this.now() +
                lifetimeMs -
                Math.min(TOKEN_MARGIN_MS, lifetimeMs / 2),
        }
        this.#token = token
        this.#refused = undefined
        return token
    }

    /** One request and its JSON body; every provider failure is a `SpotifyApiError`. */
    async #send(
        url: URL | string,
        init: RequestInit,
        signal: AbortSignal | undefined,
        reason?: string,
    ): Promise<Reply> {
        const timeout = AbortSignal.timeout(TIMEOUT_MS)
        let status = 0
        try {
            const response = await this.fetchApi(url, {
                ...init,
                signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            })
            status = response.status
            if (!response.ok) {
                // The refusal is known; a body that broke off changes nothing.
                await response.body?.cancel().catch(() => {})
                return {
                    ok: false,
                    status,
                    failure: failure(response, this.now(), reason),
                }
            }
            return { ok: true, status, body: await response.json() }
        } catch (error) {
            // Shutting down: not a provider failure, so it uses no attempt's verdict.
            if (signal?.aborted) throw abortReason(signal)
            // Never pass the fetch error on: its request holds the credentials.
            // Cut off halfway is no answer; only a whole one can be unreadable.
            const answered = error instanceof SyntaxError
            throw new SpotifyApiError(
                answered ? status : 0,
                reason ?? (answered ? "unreadable response" : "network"),
            )
        }
    }
}

type Reply =
    | { ok: true; status: number; body: unknown }
    | { ok: false; status: number; failure: SpotifyApiError }

function abortReason(signal: AbortSignal): unknown {
    return signal.reason ?? new DOMException("Aborted", "AbortError")
}

/** `promise`, or the caller's abort if that comes first. */
function untilAborted<T>(
    promise: Promise<T>,
    signal: AbortSignal | undefined,
): Promise<T> {
    if (!signal) return promise
    if (signal.aborted) {
        // Shared with other callers, who handle its outcome; this one has left.
        promise.catch(() => {})
        return Promise.reject(abortReason(signal))
    }
    return new Promise<T>((resolve, reject) => {
        const abort = () => reject(abortReason(signal))
        signal.addEventListener("abort", abort, { once: true })
        promise.then(resolve, reject).finally(() => {
            signal.removeEventListener("abort", abort)
        })
    })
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
    return Number.isFinite(at) ? Math.min(at, now + LONGEST_WAIT_MS) : undefined
}
