import assert from "node:assert/strict"
import { test } from "node:test"
import { olderPostsReaders } from "./olderPostsReaders.js"
import { RssOlderPosts } from "../rss/rssOlderPosts.js"
import { YouTubeOlderPosts } from "../youtube/youtubeOlderPosts.js"

const CHANNEL =
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCQXaIyeRqHjK9EK41b8J3yQ"

test("a YouTube channel reads its older videos through the Data API when the key is set", () => {
    const readers = olderPostsReaders({
        youtubeApiKey: "key",
        spotify: undefined,
        log: { warn() {} },
    })
    assert.ok(readers.readerFor(CHANNEL) instanceof YouTubeOlderPosts)
    assert.ok(
        readers.readerFor("https://example.com/feed.xml") instanceof
            RssOlderPosts,
    )
    assert.equal(
        readers.readerFor(
            "https://open.spotify.com/show/4rOoJ6Egrf8K2IrywzwOMk",
        ),
        undefined,
    )
})

test("without the key a channel loads nothing older, and that is logged once", () => {
    const warnings: string[] = []
    const readers = olderPostsReaders({
        youtubeApiKey: undefined,
        spotify: undefined,
        log: { warn: (_details, message) => warnings.push(message) },
    })
    assert.equal(readers.readerFor(CHANNEL), undefined)
    assert.equal(readers.readerFor(CHANNEL), undefined)
    assert.deepEqual(warnings, [
        "YOUTUBE_API_KEY is not set: YouTube channels do not load older Posts",
    ])
})
