import assert from "node:assert/strict"
import { test } from "node:test"
import { assertProductionKeys } from "./configPlugin.js"

const keys = {
    YOUTUBE_API_KEY: "youtube",
    SPOTIFY_CLIENT_ID: "id",
    SPOTIFY_CLIENT_SECRET: "secret",
}

test("production refuses to start without the provider keys, naming every missing one", () => {
    assert.throws(
        () =>
            assertProductionKeys({
                NODE_ENV: "production",
                SPOTIFY_CLIENT_ID: "id",
                SPOTIFY_CLIENT_SECRET: "  ",
            }),
        (error: Error) => {
            assert.match(error.message, /YOUTUBE_API_KEY/)
            assert.match(error.message, /SPOTIFY_CLIENT_SECRET/)
            assert.doesNotMatch(error.message, /SPOTIFY_CLIENT_ID/)
            return true
        },
    )
})

test("production starts with every provider key", () => {
    assert.doesNotThrow(() =>
        assertProductionKeys({ NODE_ENV: "production", ...keys }),
    )
})

test("development and tests start without provider keys", () => {
    for (const NODE_ENV of ["development", "test", undefined] as const)
        assert.doesNotThrow(() => assertProductionKeys({ NODE_ENV }))
})
