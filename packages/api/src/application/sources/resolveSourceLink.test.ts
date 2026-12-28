import assert from "node:assert/strict"
import { test } from "node:test"
import {
    InvalidSpotifyShow,
    InvalidYouTubeChannel,
    UnreadableYouTubeChannel,
} from "../../domain/sources/source.js"
import { sourcePlatforms } from "../../infrastructure/platforms/sourcePlatforms.js"
import { resolveSourceLink } from "./resolveSourceLink.js"

const brett = "UCQXaIyeRqHjK9EK41b8J3yQ"
const brettFeed = `https://www.youtube.com/feeds/videos.xml?channel_id=${brett}`
const showId = "5R4tKNUYdD3OfF1bU40aVR"

test("a youtube channel id resolves to its video feed", async () => {
    const link = await resolve(
        `https://www.youtube.com/channel/${brett}`,
        failIfCalled,
    )
    assert.equal(link, brettFeed)
})

test("a youtube handle page resolves to its video feed", async () => {
    const seen: string[] = []
    const link = await resolve(
        "https://www.youtube.com/@brettcodes/",
        async (input) => {
            seen.push(String(input))
            return new Response(
                `<link rel="alternate" href="https://www.youtube.com/feeds/videos.xml?channel_id=${brett}">`,
                { status: 200 },
            )
        },
    )
    assert.deepEqual(seen, ["https://www.youtube.com/@brettcodes"])
    assert.equal(link, brettFeed)
})

test("a youtube watch link is rejected", async () => {
    await assert.rejects(
        () =>
            resolve(
                "https://www.youtube.com/watch?v=C0GdnnJ7uTs",
                failIfCalled,
            ),
        InvalidYouTubeChannel,
    )
})

test("a youtube page without a channel feed cannot be read", async () => {
    await assert.rejects(
        () =>
            resolve(
                "https://www.youtube.com/@missing",
                async () => new Response("no feed", { status: 200 }),
            ),
        UnreadableYouTubeChannel,
    )
})

test("a spotify show link drops the tracking query", async () => {
    const link = await resolve(
        `https://open.spotify.com/show/${showId}?si=4ac060eed33e40fb`,
        failIfCalled,
    )
    assert.equal(link, `https://open.spotify.com/show/${showId}`)
})

test("a spotify episode link is rejected", async () => {
    await assert.rejects(
        () =>
            resolve(
                "https://open.spotify.com/episode/0pkPS0ks7Yx8fupXRqnPkj",
                failIfCalled,
            ),
        InvalidSpotifyShow,
    )
})

test("an rss link stays canonical", async () => {
    const link = await resolve("https://hnrss.org/frontpage/", failIfCalled)
    assert.equal(link, "https://hnrss.org/frontpage")
})

const resolve = (link: string, fetchSource: typeof fetch) =>
    resolveSourceLink(link, sourcePlatforms({ fetchSource }))

function failIfCalled(): Promise<Response> {
    throw new Error("fetch should not be called")
}
