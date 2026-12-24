import assert from "node:assert/strict"
import { test } from "node:test"
import { parseRssFeed } from "./rssFeed.js"

const PIXEL =
    '<img src="https://blog.example/stat?post=1" width="1" height="1" alt="">'

async function item(body: string) {
    const { feed } = await parseRssFeed(
        `<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
        <channel><title>Blog</title><item><guid>1</guid>${body}</item></channel></rss>`,
        "https://blog.example/feed",
    )
    return feed.items[0]!
}

const encoded = (html: string) =>
    `<content:encoded><![CDATA[${html}]]></content:encoded>`

test("an article a feed gives only as content:encoded is the Post's text", async () => {
    const post = await item(
        encoded(
            `<p>${"Word ".repeat(200)}</p><img src="https://blog.example/a.png">`,
        ),
    )
    assert.match(post.content, /^<p>Word /)
    assert.match(post.contentSnippet, /^Word Word /)
    assert.ok(post.contentSnippet.length <= 240)
    assert.equal(post.imageUrl, "https://blog.example/a.png")
})

test("a counting pixel is neither the article's picture nor in its text", async () => {
    const post = await item(encoded(`<p>Hello</p>${PIXEL}`))
    assert.equal(post.content, "<p>Hello</p>")
    assert.equal(post.imageUrl, undefined)
})

test("an item with a description keeps it as its text", async () => {
    const post = await item(
        `<description>Short</description>${encoded("<p>Long</p>")}`,
    )
    assert.equal(post.content, "Short")
    assert.equal(post.contentSnippet, "Short")
})
