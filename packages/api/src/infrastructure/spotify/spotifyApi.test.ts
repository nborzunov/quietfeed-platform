import assert from "node:assert/strict"
import { test } from "node:test"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    CREDENTIALS,
    recorded,
    recordedShow,
    SHOW_ID,
} from "../../test/support/spotifyReplay.js"
import { SpotifyApi, SpotifyApiError } from "./spotifyApi.js"

const NOW = Date.parse("2026-12-08T12:00:00Z")

test("the app token comes from the client credentials flow and is reused until it expires", async () => {
    const fetchApi = recordedShow()
    let now = NOW
    const api = new SpotifyApi(CREDENTIALS, fetchApi, () => now)

    await api.episodes(SHOW_ID, 0)
    await api.episodes(SHOW_ID, 50)
    await api.show(SHOW_ID)

    const tokens = fetchApi.calls.filter((call) => call.route === "token")
    assert.equal(tokens.length, 1)
    const request = tokens[0]!
    assert.equal(
        request.url.toString(),
        "https://accounts.spotify.com/api/token",
    )
    assert.equal(request.init?.method, "POST")
    assert.equal(request.init?.body, "grant_type=client_credentials")
    const headers = new Headers(request.init?.headers)
    assert.equal(
        headers.get("authorization"),
        `Basic ${Buffer.from(`${CREDENTIALS.clientId}:${CREDENTIALS.clientSecret}`).toString("base64")}`,
    )
    const { access_token: token } = recorded<{ access_token: string }>(
        "token.json",
    )
    for (const call of fetchApi.calls.filter((c) => c.route !== "token"))
        assert.equal(
            new Headers(call.init?.headers).get("authorization"),
            `Bearer ${token}`,
        )

    // An hour-long token is renewed a minute before it expires.
    now = NOW + 58 * 60_000
    await api.show(SHOW_ID)
    assert.equal(fetchApi.calls.filter((c) => c.route === "token").length, 1)
    now = NOW + 59 * 60_000 + 1
    await api.show(SHOW_ID)
    assert.equal(fetchApi.calls.filter((c) => c.route === "token").length, 2)
})

test("calls made together share one token request", async () => {
    const fetchApi = recordedShow()
    const api = new SpotifyApi(CREDENTIALS, fetchApi, () => NOW)
    await Promise.all([
        api.show(SHOW_ID),
        api.episodes(SHOW_ID, 0),
        api.episodes(SHOW_ID, 50),
    ])
    assert.equal(fetchApi.calls.filter((c) => c.route === "token").length, 1)
})

test("episodes are read 50 per page from an offset, in the configured market", async () => {
    const fetchApi = recordedShow()
    const api = new SpotifyApi(CREDENTIALS, fetchApi, () => NOW)
    await api.episodes(SHOW_ID, 50)
    const call = fetchApi.calls.find((c) => c.route === "episodes:50")!
    assert.equal(call.url.origin, "https://api.spotify.com")
    assert.equal(call.url.pathname, `/v1/shows/${SHOW_ID}/episodes`)
    assert.equal(call.url.searchParams.get("limit"), "50")
    assert.equal(call.url.searchParams.get("offset"), "50")
    assert.equal(call.url.searchParams.get("market"), "US")
})

test("a token Spotify rejects early is renewed once", async () => {
    const fetchApi = recordedShow({
        show: [
            { status: 401, body: recorded("token-expired.json") },
            { body: recorded("show.json") },
        ],
    })
    const api = new SpotifyApi(CREDENTIALS, fetchApi, () => NOW)
    const show = await api.show(SHOW_ID)
    assert.equal(show?.name, "The Idea Roastery ")
    assert.equal(fetchApi.calls.filter((c) => c.route === "token").length, 2)

    const refused = new SpotifyApi(
        CREDENTIALS,
        recordedShow({
            show: { status: 401, body: recorded("token-expired.json") },
        }),
        () => NOW,
    )
    await assert.rejects(refused.show(SHOW_ID), (error) => {
        assert.ok(error instanceof SpotifyApiError)
        assert.equal(error.status, 401)
        return true
    })
})

test("a rate limit is a provider failure that carries Retry-After", async () => {
    const api = new SpotifyApi(
        CREDENTIALS,
        recordedShow({
            "episodes:0": {
                status: 429,
                body: recorded("rate-limited.json"),
                headers: { "retry-after": "30" },
            },
        }),
        () => NOW,
    )
    await assert.rejects(api.episodes(SHOW_ID, 0), (error) => {
        assert.ok(error instanceof SpotifyApiError)
        assert.ok(error instanceof SourceUnavailable)
        assert.equal(error.status, 429)
        assert.equal(error.retryAt, NOW + 30_000)
        assert.equal(error.removed, false)
        return true
    })
})

test("a show Spotify does not have reads as undefined", async () => {
    const api = new SpotifyApi(
        CREDENTIALS,
        recordedShow({
            show: { status: 404, body: recorded("not-found.json") },
            "episodes:0": { status: 404, body: recorded("not-found.json") },
        }),
        () => NOW,
    )
    assert.equal(await api.show(SHOW_ID), undefined)
    assert.equal(await api.episodes(SHOW_ID, 0), undefined)
})

test("bad credentials and network failures never reveal the secret", async () => {
    const rejected = new SpotifyApi(
        CREDENTIALS,
        recordedShow({
            token: { status: 400, body: recorded("token-invalid-client.json") },
        }),
        () => NOW,
    )
    await assert.rejects(rejected.show(SHOW_ID), (error) => {
        assert.ok(error instanceof SpotifyApiError)
        assert.equal(error.status, 400)
        assert.ok(!error.message.includes(CREDENTIALS.clientSecret))
        return true
    })

    const offline = new SpotifyApi(CREDENTIALS, (async () => {
        throw new TypeError(`fetch failed: ${CREDENTIALS.clientSecret}`)
    }) as typeof fetch)
    await assert.rejects(offline.show(SHOW_ID), (error) => {
        assert.ok(error instanceof SpotifyApiError)
        assert.ok(!error.message.includes(CREDENTIALS.clientSecret))
        return true
    })
})

test("a shutdown aborts as an abort, not a provider failure", async () => {
    const controller = new AbortController()
    const api = new SpotifyApi(CREDENTIALS, (async (
        _input: unknown,
        init?: RequestInit,
    ) => {
        controller.abort(new Error("shutting down"))
        throw init?.signal?.reason ?? new Error("aborted")
    }) as typeof fetch)
    await assert.rejects(
        api.episodes(SHOW_ID, 0, controller.signal),
        (error) => {
            assert.ok(!(error instanceof SpotifyApiError))
            return true
        },
    )
})
