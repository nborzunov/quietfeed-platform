import assert from "node:assert/strict"
import { test } from "node:test"
import { faultOf, SourceUnavailable } from "../domain/sources/refreshPolicy.js"
import { InvalidOlderPostsCursor } from "../application/feeds/olderPostsReader.js"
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
