import assert from "node:assert/strict"
import { test } from "node:test"
import { RssFeedFetcher } from "./rssFeedFetcher.js"

const channelId = "UCQXaIyeRqHjK9EK41b8J3yQ"

test("ordinary RSS loading uses the supplied transport and returns normalized Posts", async () => {
    const reader = new RssFeedFetcher(
        async () =>
            new Response(`<?xml version="1.0"?>
        <rss version="2.0"><channel><title>Example</title><link>https://example.com/</link>
        <item><guid>post-1</guid><title>A post</title><link>https://example.com/post</link>
        <description>Hello</description></item></channel></rss>`),
    )
    const feed = await reader.fetch("https://example.invalid/rss")
    assert.equal(feed.kind, "posts")
    assert.equal(feed.title, "Example")
    assert.equal(feed.items[0]?.id, "post-1")
    assert.equal(feed.items[0]?.title, "A post")
    assert.equal(feed.items[0]?.contentSnippet, "Hello")
})

test("YouTube XML and channel artwork both use the supplied transport", async () => {
    const reader = new RssFeedFetcher(async (input) => {
        if (new URL(String(input)).pathname.endsWith("/videos.xml")) {
            return new Response(`<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
                <title>Example channel</title><entry><id>yt:video:C0GdnnJ7uTs</id><yt:videoId>C0GdnnJ7uTs</yt:videoId>
                <title>A video</title></entry></feed>`)
        }
        return new Response(
            '<meta property="og:image" content="https://yt3.googleusercontent.com/avatar">',
        )
    })
    const feed = await reader.fetch(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
    )
    assert.equal(feed.kind, "video")
    assert.equal(feed.items[0]?.id, "C0GdnnJ7uTs")
    assert.equal(feed.imageUrl, "https://yt3.googleusercontent.com/avatar")
})

test("YouTube handle discovery uses the reader transport", async () => {
    const reader = new RssFeedFetcher(
        async () =>
            new Response(
                `<link href="https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}">`,
            ),
    )
    assert.equal(
        await reader.resolve("https://www.youtube.com/@example"),
        `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
    )
})

test("known Source identity can be resolved without accessing the network", async () => {
    const reader = new RssFeedFetcher(async () => {
        throw new Error("network unavailable")
    })
    assert.equal(
        await reader.resolve("https://source.example/feed/#latest"),
        "https://source.example/feed",
    )
})

test("a stored link of a platform's site that is not its Source link is read as a feed", async () => {
    for (const link of [
        `https://www.youtube.com/channel/${channelId}`,
        "https://www.youtube.com/feeds/videos.xml?playlist_id=PL1",
        "https://open.spotify.com/episode/0pkPS0ks7Yx8fupXRqnPkj",
    ]) {
        const read: string[] = []
        const feed = await new RssFeedFetcher(async (input) => {
            read.push(String(input))
            return new Response(
                '<rss version="2.0"><channel><title>Plain</title></channel></rss>',
            )
        }).fetch(link)
        assert.equal(feed.title, "Plain")
        assert.equal(feed.kind, "posts")
        assert.deepEqual(read, [link])
    }
})
