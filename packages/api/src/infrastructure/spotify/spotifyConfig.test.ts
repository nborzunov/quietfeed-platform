import assert from "node:assert/strict"
import { test } from "node:test"
import { SpotifyApi } from "./spotifyApi.js"
import { spotifyApiFromConfig } from "./spotifyConfig.js"

function settings(values: {
    SPOTIFY_CLIENT_ID?: string
    SPOTIFY_CLIENT_SECRET?: string
}) {
    return { ...values, SPOTIFY_MARKET: "US" }
}

test("the Web API is used only with both the client ID and the secret", () => {
    const warnings: string[] = []
    const log = {
        warn: (message: string) => warnings.push(message),
        error: (message: string) => warnings.push(message),
    }

    assert.ok(
        spotifyApiFromConfig(
            settings({
                SPOTIFY_CLIENT_ID: "id",
                SPOTIFY_CLIENT_SECRET: "secret",
            }),
            log,
        ) instanceof SpotifyApi,
    )
    assert.equal(spotifyApiFromConfig(settings({}), log), undefined)
    assert.deepEqual(warnings, [])

    assert.equal(
        spotifyApiFromConfig(settings({ SPOTIFY_CLIENT_ID: "id" }), log),
        undefined,
    )
    assert.deepEqual(warnings, [
        "Only one of SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET is set: the Spotify Web API is not used",
    ])
})
