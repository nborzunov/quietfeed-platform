import assert from "node:assert/strict"
import { test } from "node:test"
import {
    faultOf,
    SourceUnavailable,
} from "../domain/sources/refreshPolicy.js"
import { SpotifyApiError } from "./spotify/spotifyApi.js"
import { YouTubeApiError } from "./youtube/youtubeOlderPosts.js"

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
