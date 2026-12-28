import assert from "node:assert/strict"
import { test } from "node:test"
import { fetchedPost } from "../../application/feeds/fetchedPost.js"
import { imageUses } from "../../domain/images/imageOrigins.js"
import { postSummary } from "../../domain/posts/post.js"
import parserUtils from "rss-parser/lib/utils.js"
import { htmlSnippet } from "./feedHtml.js"
import { parseRssFeed, readArticle, readRssFeed } from "./rssFeed.js"
import {
    BLOG_FEED,
    PODCAST_FEED,
    SUBSTACK_FEED,
    SUBSTACK_MOSTLY_AUDIO,
    SUBSTACK_VOICEOVERS,
    recordedSources,
} from "../../test/support/rssReplay.js"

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
        'width="1.0" height="1.0"',
        'width=" 1" height=" 1"',
        'width="1"height="1"',
        'alt="a > b" width="1" height="1"',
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
test("an article of any shape is read in reasonable time", () => {
    const shapes = ["<img ", "<img src=", "<b>", "<b></i>", "<svg>", "<"].map(
        (part) => part.repeat(1_000_000 / part.length),
    )
    const oneTag = `<img ${"a ".repeat(5_000_000)}>`
    const longValues = [
        ";",
        "(",
        `'"`,
        "/*",
        "!",
        " ",
        "1",
        "width:1",
        "width:0;",
        "a:(",
    ].flatMap((part) => {
        const value = part.repeat(5_000_000 / part.length)
        const quoted = value.replaceAll('"', "&quot;")
        return ["", "width:"].map(
            (name) =>
                `<img width="0" height="0" sizes="${quoted}" style="${name}${quoted}">`,
        )
    })
    for (const html of [...shapes, oneTag, ...longValues]) {
        const started = performance.now()
        readArticle(html)
        const spent = performance.now() - started
        assert.ok(spent < 5_000, `${html.slice(0, 24)} ${spent}`)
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

const PICTURE = "https://blog.example/a.png"
const described = (html: string) =>
    `<description><![CDATA[${html}]]></description>`

test("a picture is found whatever its alternative text says", async () => {
    for (const alt of ["I <3 this", "a<b", "a < b"])
        for (const text of [encoded, described]) {
            const post = await item(text(`<img alt="${alt}" src="${PICTURE}">`))
            assert.equal(post.imageUrl, PICTURE, `${text.name} ${alt}`)
        }
    const post = await item(encoded(`<img alt="a > b" src="${PICTURE}">`))
    assert.equal(post.imageUrl, PICTURE)
})

test("an article's picture is the first one that can be shown", async () => {
    for (const unusable of [
        '<img src="/a.png">',
        '<img src="http://blog.example/b.png">',
        '<img src="data:image/gif;base64,R0lGOD">',
        '<img data-src="https://blog.example/b.png">',
        PIXEL,
    ]) {
        const post = await item(encoded(`${unusable}<img src="${PICTURE}">`))
        assert.equal(post.imageUrl, PICTURE, unusable)
    }
    const lazy = `<img src="${PICTURE}" data-src="https://blog.example/b.png">`
    assert.equal((await item(encoded(lazy))).imageUrl, PICTURE)
})

async function assertPicture(attributes: string, kept: boolean) {
    const picture = `<img src="${PICTURE}" ${attributes}>`
    const post = await item(encoded(`<p>Hello</p>${picture}`))
    const content = kept ? `<p>Hello</p>${picture}` : "<p>Hello</p>"
    assert.equal(post.content, content, attributes)
    assert.equal(post.imageUrl, kept ? PICTURE : undefined, attributes)
}

test("a picture hidden or sized as a pixel by its style is a counting pixel", async () => {
    for (const style of [
        "display:none",
        " DISPLAY : None ! Important ; ",
        "color:red;;display:none",
        "display:none!important;display:block",
        "/* width:100% */display:none",
        "width:1px;height:1px",
        "width:0;height:0",
        "Width: 0.5PX; Height: 1px !important",
        "height:0px",
        "width:0%",
        "width:100%;width:1px",
        "width:1px;max-width:100%;min-height:20px",
    ])
        for (const size of [
            "",
            'width="600" height="400"',
            'width="0" height="0" sizes="100vw"',
        ])
            await assertPicture(`${size} style="${style}"`, false)
})

test("a picture of no size that its style or sizes gives one is a real picture", async () => {
    for (const real of [
        'sizes="100vw" style="width:100%;height:auto"',
        'style="width:100%;height:auto"',
        'style="WIDTH : 100VW !IMPORTANT; height: auto"',
        'style="width:auto;height:300px"',
        'style="width:auto;height:auto"',
        'style="width:min(100%, 600px)"',
        'style="width:1px;width:20rem"',
        'style="width:100%!important;width:0"',
        'style="display:none;display:block;width:1em"',
        'sizes="100vw"',
        'sizes="(max-width: 600px) 100vw, 50vw"',
        'sizes="(max-width: 1px) 1px, calc(100vw - 1px)"',
        'sizes="100vw" style="color:transparent"',
    ])
        await assertPicture(`width="0" height="0" ${real}`, true)
})

test("a pixel's size stays one when nothing gives it a real size", async () => {
    for (const rest of [
        'style=""',
        'style="max-width:100%;height:auto"',
        'style="min-width:20px;border-width:3px"',
        'style="width:;height"',
        'style="/* width:100% */"',
        'sizes=""',
        'sizes="auto"',
        'sizes="(max-width: 1px) 100vw, 1px"',
    ])
        await assertPicture(`width="0" height="0" ${rest}`, false)
    // Unlike 0, a size of 1 is the file's own.
    await assertPicture('width="1" height="1" sizes="100vw"', false)
    await assertPicture('width="1" height="1" style="width:100%"', false)
})

test("other styles leave a picture in its article", async () => {
    for (const style of [
        "max-width:1px;max-height:0;min-width:0;min-height:0",
        "border-width:0;line-height:1px;--width:0",
        "width:1em;height:1%",
        "width:auto;height:auto",
        "display:block",
        "/* display:none */",
        "background:url(data:image/svg+xml;display:none;width:0)",
        "content:'a;display:none;b'",
        "width:100%;height:auto",
    ])
        for (const size of ["", 'width="600" height="400"'])
            await assertPicture(`${size} style="${style}"`, true)
})

test("only the counting pixel leaves an article's text", async () => {
    for (const [before, after] of [
        ["<!-- note -->", "<p>Bye</p>"],
        ["a &amp; b < c", " & d"],
        ["<p title='<img width=1 height=1>'>Hi", "</p>"],
        ["<ul><li>One<li>Two", "</ul><br>"],
    ]) {
        const post = await item(encoded(before + PIXEL + after))
        assert.equal(post.content, before! + after)
    }
})

test("a feed the parser crashes on does not make the next one fail", async () => {
    for (let round = 0; round < 3; round += 1) {
        await assert.rejects(item("<title><_/></title>"))
        assert.equal((await item("<title>Good</title>")).title, "Good")
    }
})

test("a feed with broken picture tags is read at once", async () => {
    for (const html of ["<img ".repeat(200_000), `<img ${"a".repeat(1e6)}`]) {
        const started = performance.now()
        for (const body of [
            `<description><![CDATA[${html}]]></description>`,
            encoded(html),
        ]) {
            const post = fetchedPost("https://b.example", await item(body))
            // What a refresh and a list read of it.
            imageUses({ posts: [post] })
            postSummary(post)
        }
        const took = performance.now() - started
        assert.ok(took < 3_000, `took ${Math.round(took)} ms`)
    }
})

test("the parser makes its snippets with our reader", () => {
    assert.equal(parserUtils.getSnippet, htmlSnippet)
})

test("a real podcast feed is a podcast with audio and lengths; publications and blogs, read aloud or not, are not", async () => {
    const read = async (link: string) =>
        (await readRssFeed(recordedSources(), link)).feed
    const podcast = await read(PODCAST_FEED)
    assert.equal(podcast.kind, "podcast")
    for (const { audioUrl, lengthSeconds, title } of podcast.items) {
        assert.match(audioUrl ?? "", /^https:\/\//, title)
        assert.ok(lengthSeconds! > 60, title)
    }
    const audioShare = async (link: string) => {
        const { kind, items } = await read(link)
        assert.equal(kind, "posts", link)
        return items.filter(({ audioUrl }) => audioUrl).length / items.length
    }
    assert.equal(await audioShare(BLOG_FEED), 0)
    assert.equal(await audioShare(SUBSTACK_FEED), 0)
    assert.ok((await audioShare(SUBSTACK_VOICEOVERS)) > 0)
    assert.ok((await audioShare(SUBSTACK_MOSTLY_AUDIO)) > 0.5)
})

test("a podcast needs both its category and audio on most items", async () => {
    const kindOf = async (category: string, enclosures: string[]) =>
        (
            await parseRssFeed(
                `<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>Show</title>${category}
                ${enclosures.map((enclosure, index) => `<item><guid>${index}</guid>${enclosure}</item>`).join("")}</channel></rss>`,
                "https://show.example/feed",
            )
        ).feed.kind
    const category = '<itunes:category text="Arts"/>'
    const audio = '<enclosure url="https://a.example/1.mp3" type="audio/mpeg"/>'
    assert.equal(await kindOf(category, [audio, audio, ""]), "podcast")
    assert.equal(await kindOf(category, [audio, ""]), "posts")
    assert.equal(await kindOf("", [audio, audio]), "posts")
    assert.equal(await kindOf(category, []), "posts")
})

test("an episode's audio is the first audio file, asked for over https", async () => {
    const audioOf = async (body: string) => (await item(body)).audioUrl
    const file = (url: string, type: string) =>
        `<enclosure url="${url}" type="${type}" length="1"/>`
    assert.equal(
        await audioOf(
            file("https://a.example/cover.jpg", "image/jpeg") +
                file("http://a.example/1.mp3?x=1&amp;y=2", "audio/mpeg"),
        ),
        "https://a.example/1.mp3?x=1&y=2",
    )
    assert.equal(
        await audioOf(file("https://a.example/1.m4a", "")),
        "https://a.example/1.m4a",
    )
    for (const other of [
        file("https://a.example/1.mp4", "video/mp4"),
        file("https://a.example/1", ""),
        file("javascript:alert(1)//1.mp3", "audio/mpeg"),
        file("nowhere", "audio/mpeg"),
    ])
        assert.equal(await audioOf(other), undefined, other)
})
