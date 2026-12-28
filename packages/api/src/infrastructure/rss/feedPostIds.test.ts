import assert from "node:assert/strict"
import { test } from "node:test"
import { RssFeedFetcher } from "./rssFeedFetcher.js"
import { RssOlderPosts } from "./rssOlderPosts.js"

const FEED = "https://blog.example/feed"
const xml = `<rss version="2.0"><channel><title>Blog</title>
    <item><guid>vimeo:123</guid><title>One</title><link>https://blog.example/1</link></item>
    </channel></rss>`
const fetchPage: typeof fetch = async () => new Response(xml)

test("polling and older Posts give a feed's item the same id, never a platform's", async () => {
    const polled = await new RssFeedFetcher(fetchPage).fetch(FEED)
    const older = await new RssOlderPosts(fetchPage).readPage(FEED, undefined)
    const own = `${FEED}#vimeo:123`
    assert.deepEqual(
        [...polled.items, ...older.items].map(({ id }) => id),
        [own, own],
    )
})
