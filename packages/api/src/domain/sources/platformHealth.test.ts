import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidRssLink } from "../../application/sources/refreshSource.js"
import {
    sharedAnswer,
    UnreadableAnswer,
} from "../../infrastructure/platforms/readAnswer.js"
import { SpotifyApiError } from "../../infrastructure/spotify/spotifyApi.js"
import { failureReasonOf } from "./platformHealth.js"
import { AccountHidden, SourceUnavailable } from "./refreshPolicy.js"
import { PrivateProfile, UnreadableYouTubeChannel } from "./source.js"

const answered = (status: number) =>
    new SourceUnavailable(`Provider unavailable (${status})`, 0, false, status)
/** The same failure at an address every Source of the platform needs. */
const shared = (error: Error) =>
    sharedAnswer(Promise.reject(error)).catch((thrown: unknown) => thrown)

test("every failed refresh has one of the operator's reasons", async () => {
    const cases: [unknown, string][] = [
        [answered(403), "blocked"],
        [answered(401), "blocked"],
        [await shared(answered(403)), "blocked"],
        [new SpotifyApiError(403, "forbidden"), "ours"],
        [answered(429), "rate-limited"],
        [new SpotifyApiError(429, "limit"), "rate-limited"],
        [answered(404), "not-found"],
        [new SourceUnavailable("gone", undefined, true), "not-found"],
        [new AccountHidden("suspended"), "not-found"],
        [new PrivateProfile(), "not-found"],
        [answered(503), "site-error"],
        [new UnreadableAnswer(), "unreadable"],
        [await shared(new UnreadableAnswer()), "unreadable"],
        [new InvalidRssLink("source"), "unreadable"],
        [new UnreadableYouTubeChannel("source"), "unreadable"],
        [new SourceUnavailable("could not be reached"), "no-answer"],
        [new InvalidRssLink("unclear"), "no-answer"],
        [new SpotifyApiError(0, "network"), "no-answer"],
        [new SpotifyApiError(401, "token"), "ours"],
        [new Error("database is down"), "ours"],
    ]
    for (const [error, reason] of cases)
        assert.equal(failureReasonOf(error), reason, String(error))
})
