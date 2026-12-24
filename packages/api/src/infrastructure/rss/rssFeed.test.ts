import assert from "node:assert/strict"
import { test } from "node:test"
import { imageFromHtml, parseRssFeed, readArticle } from "./rssFeed.js"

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

test("an article that is markup instead of text leaves the feed readable", async () => {
    for (const body of [
        "<content:encoded><p>Hi</p></content:encoded>",
        '<content:encoded type="html"/>',
    ]) {
        const post = await item(`<title>Hello</title>${body}`)
        assert.equal(post.title, "Hello")
        assert.equal(post.content, "")
        assert.equal(post.contentSnippet, "")
    }
})

test("a counting pixel is recognised however its size is written", async () => {
    for (const size of [
        "width='1' height='1'",
        "width=1 height=1",
        'height="0" width="0"',
        'WIDTH="1px" HEIGHT="1px"',
    ]) {
        const post = await item(
            encoded(`<p>Hello</p><img src="https://blog.example/s" ${size}/>`),
        )
        assert.equal(post.content, "<p>Hello</p>", size)
        assert.equal(post.imageUrl, undefined, size)
    }
    const picture =
        '<img src="https://blog.example/a.png" width="1" height="10">'
    const post = await item(encoded(picture))
    assert.equal(post.content, picture)
    assert.equal(post.imageUrl, "https://blog.example/a.png")
})

// Without the feed around it: rss-parser is slow on such text by itself.
test("an article of unclosed pictures is read in reasonable time", () => {
    for (const tag of ["<img ", '<img width="1" ', "<img src="]) {
        const started = performance.now()
        readArticle(tag.repeat(200_000 / tag.length))
        assert.ok(performance.now() - started < 2_000, tag)
    }
})

test("text of any shape is searched for pictures in reasonable time", () => {
    const shapes = [
        "<img ",
        "<img src=",
        '<img width="1" ',
        "<img < ",
        "<b>",
        "<b></i>",
        "<",
    ].map((part) => part.repeat(1_000_000 / part.length))
    const inOneTag = [" ", "< ", "src ", "width ", 'src="'].map(
        (part) => `<img width=${part.repeat(200_000 / part.length)}>`,
    )
    for (const html of [...shapes, ...inOneTag])
        for (const read of [readArticle, imageFromHtml]) {
            const started = performance.now()
            read(html)
            const label = `${read.name} ${html.slice(0, 24)}`
            assert.ok(performance.now() - started < 2_000, label)
        }
})

test("an article with unescaped markup is left out, not given with words missing", async () => {
    const post = await item(
        '<content:encoded>Read <a href="https://blog.example">this</a> now</content:encoded>',
    )
    assert.equal(post.content, "")
    assert.equal(post.contentSnippet, "")
})

test("an article may be escaped text, and its element may have attributes", async () => {
    for (const body of [
        "<content:encoded>&lt;p&gt;Hi&lt;/p&gt;</content:encoded>",
        '<content:encoded type="html"><![CDATA[<p>Hi</p>]]></content:encoded>',
    ]) {
        const post = await item(body)
        assert.equal(post.content, "<p>Hi</p>", body)
        assert.equal(post.contentSnippet, "Hi", body)
    }
})

test("a picture is found whatever its description says", () => {
    assert.equal(
        imageFromHtml('<img alt="1 < 2" src="https://blog.example/a.png">'),
        "https://blog.example/a.png",
    )
})
