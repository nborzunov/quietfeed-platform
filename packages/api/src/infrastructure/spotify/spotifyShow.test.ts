import assert from "node:assert/strict"
import { test } from "node:test"
import { UnreadableSpotifyShow } from "../../domain/sources/source.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"

const showId = "5R4tKNUYdD3OfF1bU40aVR"

test("a spotify show is a podcast source", async () => {
    const state = {
        entities: {
            items: {
                [`spotify:show:${showId}`]: {
                    name: "The Idea Roastery ",
                    pages: {
                        items: [
                            {
                                entity: {
                                    data: {
                                        id: "0pkPS0ks7Yx8fupXRqnPkj",
                                        name: "Why does reading still matter?",
                                        description:
                                            "Jason and Herman discuss their reading habits.",
                                        releaseDate: {
                                            isoString: "2026-10-09T08:58:00Z",
                                        },
                                    },
                                },
                            },
                        ],
                    },
                },
            },
        },
    }
    const reader = new RssFeedFetcher(async () => spotifyPage(state))
    const feed = await reader.fetch(`https://open.spotify.com/show/${showId}`)

    assert.equal(feed.kind, "podcast")
    assert.equal(feed.title, "The Idea Roastery")
    assert.equal(feed.items.length, 1)
    const expected = {
        id: "0pkPS0ks7Yx8fupXRqnPkj",
        title: "Why does reading still matter?",
        link: "https://open.spotify.com/episode/0pkPS0ks7Yx8fupXRqnPkj",
        pubDate: "2026-10-09T08:58:00Z",
        content: "Jason and Herman discuss their reading habits.",
        contentSnippet: "Jason and Herman discuss their reading habits.",
        summary: "Jason and Herman discuss their reading habits.",
    }
    for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
        assert.equal(feed.items[0]?.[key], expected[key])
    }
})

test("a spotify page without the show cannot be read", async () => {
    const reader = new RssFeedFetcher(async () => spotifyPage({}))
    await assert.rejects(
        () => reader.fetch(`https://open.spotify.com/show/${showId}`),
        UnreadableSpotifyShow,
    )
})

function spotifyPage(state: unknown): Response {
    const encoded = Buffer.from(JSON.stringify(state)).toString("base64")
    return new Response(`<script id="initialState">${encoded}</script>`)
}
