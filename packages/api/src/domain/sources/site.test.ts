import assert from "node:assert/strict"
import { test } from "node:test"
import { siteOf } from "./site.js"

test("Sources of one service share a site; any other Source's site is its host", () => {
    const youtube = siteOf(
        "https://www.youtube.com/feeds/videos.xml?channel_id=a",
    )
    assert.equal(siteOf("https://youtube.com/feeds/videos.xml?user=b"), youtube)
    assert.equal(
        siteOf("https://one.bandcamp.com/music"),
        siteOf("https://two.bandcamp.com/music"),
    )
    assert.equal(
        siteOf("https://api.soundcloud.com/users/1"),
        siteOf("https://feeds.soundcloud.com/users/2/sounds.rss"),
    )
    assert.equal(siteOf("https://www.blog.example/feed"), "blog.example")
    assert.notEqual(
        siteOf("https://a.example.com/feed"),
        siteOf("https://b.example.com/feed"),
    )
    assert.notEqual(
        siteOf("https://notsubstack.com/feed"),
        siteOf("https://a.substack.com/feed"),
    )
})
