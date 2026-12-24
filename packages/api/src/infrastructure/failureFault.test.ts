import assert from "node:assert/strict"
import { test } from "node:test"
import { faultOf, SourceUnavailable } from "../domain/sources/refreshPolicy.js"
import { InvalidOlderPostsCursor } from "../application/feeds/olderPostsReader.js"
import { complete } from "./platforms/readSource.js"
import { RssFeedFetcher } from "./rss/rssFeedFetcher.js"
import { SpotifyApi, SpotifyApiError } from "./spotify/spotifyApi.js"
import {
    YouTubeApiError,
    YouTubeOlderPosts,
} from "./youtube/youtubeOlderPosts.js"

test("a failure is the Source's only when the Source answered with it", () => {
    const answered = new SourceUnavailable("gone", undefined, true, 404)
    assert.equal(faultOf(answered), "source")
    assert.equal(faultOf(new SourceUnavailable("no answer")), "unclear")
    assert.equal(faultOf(new Error("fetch failed")), "unclear")
})

test("a refused key, a used-up quota and a rate limit of our app are ours", () => {
    for (const status of [400, 401, 403, 429])
        assert.equal(faultOf(new YouTubeApiError(status, "x")), "ours")
    for (const status of [401, 403, 429])
        assert.equal(faultOf(new SpotifyApiError(status, "error")), "ours")
    assert.equal(faultOf(new SpotifyApiError(503, "token")), "ours")
    for (const Failure of [YouTubeApiError, SpotifyApiError]) {
        assert.equal(faultOf(new Failure(0, "network")), "unclear")
        assert.equal(faultOf(new Failure(500, "error")), "source")
    }
})

test("YouTube's reason tells our key from the playlist it cannot give", () => {
    assert.equal(faultOf(new YouTubeApiError(403, "quotaExceeded")), "ours")
    assert.equal(
        faultOf(new YouTubeApiError(403, "playlistItemsNotAccessible")),
        "source",
    )
})

test("a page token YouTube no longer knows is an unreadable cursor", async () => {
    const refused = async () =>
        Response.json(
            { error: { code: 400, errors: [{ reason: "invalidPageToken" }] } },
            { status: 400 },
        )
    await assert.rejects(
        new YouTubeOlderPosts("key", refused).readPage(
            "https://www.youtube.com/feeds/videos.xml?channel_id=UCMOqf8ab-42UUQIdVoKwjlQ",
            JSON.stringify({ playlistId: "UU1", pageToken: "old" }),
        ),
        InvalidOlderPostsCursor,
    )
})

test("a Spotify token request without a usable answer is about our app", async () => {
    const credentials = { clientId: "id", clientSecret: "s", market: "US" }
    for (const reply of [
        async () => {
            throw new TypeError("fetch failed")
        },
        async () => new Response("<html>"),
    ]) {
        const error = await new SpotifyApi(credentials, reply)
            .show("show")
            .catch((error: unknown) => error)
        assert.equal(faultOf(error), "ours")
    }
})

test("a host that limits our crawler's rate is not failing", () => {
    const limited = new SourceUnavailable("busy", undefined, false, 429)
    assert.equal(faultOf(limited), "ours")
})

test("a Source that answers with something unreadable is at fault; one that gives no answer may not be", async () => {
    const links = [
        "https://example.com/feed",
        "https://www.youtube.com/feeds/videos.xml?channel_id=UCMOqf8ab-42UUQIdVoKwjlQ",
    ]
    for (const rssLink of links)
        for (const [fetchPage, fault] of [
            [async () => new Response("not a feed"), "source"],
            [
                async () => {
                    throw new TypeError("fetch failed")
                },
                "unclear",
            ],
        ] as const) {
            const error = await new RssFeedFetcher(fetchPage)
                .fetch(rssLink)
                .catch((error: unknown) => error)
            assert.equal(faultOf(error), fault, `${rssLink} ${fault}`)
        }
})

/** Headers arrive, then the connection breaks. */
const cutOff = async () =>
    new Response(
        new ReadableStream({
            start(controller) {
                controller.enqueue(new TextEncoder().encode("<rss"))
                controller.error(new TypeError("terminated"))
            },
        }),
    )

test("an answer cut off halfway may be our connection's fault", async () => {
    for (const rssLink of [
        "https://example.com/feed",
        "https://www.youtube.com/feeds/videos.xml?channel_id=UCMOqf8ab-42UUQIdVoKwjlQ",
        "https://open.spotify.com/show/4rOoJ6Egrf8K2IrywzwOMk",
    ]) {
        const error = await new RssFeedFetcher(cutOff)
            .fetch(rssLink)
            .catch((error: unknown) => error)
        assert.equal(faultOf(error), "unclear", rssLink)
    }
    let calls = 0
    const api = new SpotifyApi(
        { clientId: "id", clientSecret: "s", market: "US" },
        async () =>
            calls++ === 0
                ? Response.json({ access_token: "t", expires_in: 3600 })
                : cutOff(),
    )
    const error = await api.show("show").catch((error: unknown) => error)
    assert.equal(faultOf(error), "unclear")
})

test("a refusal keeps its status when its body is cut off", async () => {
    const credentials = { clientId: "id", clientSecret: "s", market: "US" }
    const refusal = async (status: number) =>
        new Response((await cutOff()).body, { status })
    for (const [token, status] of [
        [() => refusal(401), 401],
        [async () => Response.json({ access_token: "t" }), 429],
    ] as const) {
        let calls = 0
        const api = new SpotifyApi(credentials, async () =>
            calls++ === 0 ? token() : refusal(status),
        )
        const error = await api.show("show").catch((error: unknown) => error)
        assert.ok(error instanceof SpotifyApiError)
        assert.equal(error.status, status)
        assert.equal(faultOf(error), "ours")
    }
})

test("a page read in full keeps the address it was redirected to", async () => {
    const seen: string[] = []
    const redirected = async (input: string | URL | Request) => {
        const response = new Response("<html></html>")
        Object.defineProperty(response, "url", { value: `${input}?final` })
        return response
    }
    const whole = await complete(await redirected("https://example.com/a"))
    seen.push(whole.url)
    assert.deepEqual(seen, ["https://example.com/a?final"])
    assert.equal(await whole.text(), "<html></html>")
})
