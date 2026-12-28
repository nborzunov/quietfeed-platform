import assert from "node:assert/strict"
import { test } from "node:test"
import { feedPostId } from "./feedPostId.js"

const FEED = "https://blog.example/feed"

test("a feed's own ids stay as they are", () => {
    for (const id of ["https://blog.example/?p=1", "42", "tag:blog,2026:1"])
        assert.equal(feedPostId(id, FEED), id)
})

test("a feed cannot take the id of a platform's Post", () => {
    for (const id of [
        "vimeo:1",
        "twitch:1",
        "telegram:news/1",
        "soundcloud:1",
        "bandcamp:band/album/1",
        "at://did:plc:a/app.bsky.feed.post/1",
    ]) {
        const own = feedPostId(id, FEED)
        assert.equal(own, `${FEED}#${id}`)
        // Read again on another way, it is the same Post.
        assert.equal(feedPostId(own, FEED), own)
    }
})

test("space around an id, which a Post drops, does not hide a platform's id", () => {
    for (const space of [" ", "\n", "\u00a0"])
        assert.equal(feedPostId(`${space}vimeo:1`, FEED), `${FEED}#vimeo:1`)
})

test("Bluesky's own RSS feeds keep their ids, which Posts are stored under", () => {
    const id = "at://did:plc:a/app.bsky.feed.post/1"
    for (const site of ["https://bsky.app", "https://www.bsky.app"])
        assert.equal(feedPostId(id, `${site}/profile/did:plc:a/rss`), id)
    assert.notEqual(feedPostId(id, "https://bsky.app.example/rss"), id)
})
