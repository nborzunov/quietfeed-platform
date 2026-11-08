import assert from "node:assert/strict"
import { test } from "node:test"
import { UnreadableSpotifyShow } from "../../domain/sources/source.js"
import { readSpotifyShow } from "./spotifyShow.js"

const showId = "5R4tKNUYdD3OfF1bU40aVR"

test("a spotify show is a podcast source", () => {
    const fetchedAt = new Date("2026-11-08T12:00:00Z")
    const feed = readSpotifyShow({
        entities: {
            items: {
                [`spotify:show:${showId}`]: {
                    name: "The Idea Roastery ",
                    pages: {
                        items: [{
                            entity: {
                                data: {
                                    id: "0pkPS0ks7Yx8fupXRqnPkj",
                                    name: "Why does reading still matter?",
                                    description: "Jason and Herman discuss their reading habits.",
                                    releaseDate: { isoString: "2026-10-09T08:58:00Z" },
                                },
                            },
                        }],
                    },
                },
            },
        },
    }, showId, fetchedAt)

    assert.equal(feed.kind, "podcast")
    assert.equal(feed.title, "The Idea Roastery")
    assert.equal(feed.fetchedAt, fetchedAt)
    assert.deepEqual(feed.items, [{
        id: "0pkPS0ks7Yx8fupXRqnPkj",
        title: "Why does reading still matter?",
        link: "https://open.spotify.com/episode/0pkPS0ks7Yx8fupXRqnPkj",
        pubDate: "2026-10-09T08:58:00Z",
        content: "Jason and Herman discuss their reading habits.",
        contentSnippet: "Jason and Herman discuss their reading habits.",
        summary: "Jason and Herman discuss their reading habits.",
    }])
})

test("a spotify page without the show cannot be read", () => {
    assert.throws(() => readSpotifyShow({}, showId, new Date()), UnreadableSpotifyShow)
})
