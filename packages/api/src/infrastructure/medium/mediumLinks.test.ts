import assert from "node:assert/strict"
import { test } from "node:test"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    InvalidProfileLink,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import {
    type Answer,
    olderPages,
    recorded,
    siteSources,
} from "../../test/support/siteReplay.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { RssOlderPosts } from "../rss/rssOlderPosts.js"

const WRITER = "https://medium.com/feed/@ev"
const PUBLICATION = "https://medium.com/feed/better-programming"

/** A publication of Medium's own, whose name on medium.com is another's. */
const OWN_ADDRESS = `<rss version="2.0"><channel><title>OneZero - Medium</title>
    <link>https://onezero.medium.com?source=rss----444d13b52878---4</link></channel></rss>`

function medium(over: Record<string, Answer> = {}) {
    const answers: Record<string, Answer> = {
        [WRITER]: recorded("medium/writer.xml"),
        "https://ev.medium.com/feed": recorded("medium/writer.xml"),
        [PUBLICATION]: recorded("medium/publication.xml"),
        "https://onezero.medium.com/feed": OWN_ADDRESS,
        ...over,
    }
    const sources = siteSources((address) => answers[address.href])
    return { sources, reader: new RssFeedFetcher(sources) }
}

test("every link to a writer or a publication becomes its one feed", async () => {
    const { reader } = medium()
    for (const link of [
        "https://medium.com/@ev",
        "https://www.medium.com/@Ev/?source=user_profile_page---post",
        "https://medium.com/@ev/about",
        "https://ev.medium.com/",
        "https://ev.medium.com/about?source=x",
        "https://ev.medium.com/feed",
        "https://medium.com/feed/@EV/?source=rss",
        WRITER,
    ])
        assert.equal(await reader.resolve(link), WRITER, link)
    for (const link of [
        "https://medium.com/better-programming",
        "https://medium.com/Better-Programming/archive?source=x",
        PUBLICATION,
    ])
        assert.equal(await reader.resolve(link), PUBLICATION, link)
})

test("a feed's own link is known without asking Medium", async () => {
    const { sources, reader } = medium()
    await reader.resolve(WRITER)
    assert.deepEqual(sources.calls, [])
})

test("articles and Medium's own pages are not followed", async () => {
    const { sources, reader } = medium()
    for (const link of [
        "https://medium.com",
        "https://medium.com/@ev/making-social-social-again-0126fa5c6ce8",
        "https://medium.com/better-programming/calling-aws-bedrock-from-code-3f456a51ff99?source=rss",
        "https://ev.medium.com/how-you-can-help-the-amazon-rainforest-today-f394d68d4e7",
        "https://medium.com/p/0126fa5c6ce8",
        "https://medium.com/tag/programming",
        "https://medium.com/search?q=rust",
        "https://medium.com/m/signin",
        "https://medium.com/me/lists",
    ])
        await assert.rejects(reader.resolve(link), InvalidProfileLink, link)
    assert.deepEqual(sources.calls, [])
})

test("a publication at its own medium.com address is not taken for a writer of that name", async () => {
    const { reader } = medium()
    await assert.rejects(
        reader.resolve("https://onezero.medium.com"),
        InvalidProfileLink,
    )
    const feed = "https://onezero.medium.com/feed"
    assert.equal(await reader.resolve(feed), feed)
})

test("a publication at its own medium.com address has one feed link", async () => {
    const { reader } = medium()
    for (const link of [
        "https://onezero.medium.com/feed?source=rss",
        "http://onezero.medium.com/feed/",
        "https://www.onezero.medium.com/feed",
        "https://OneZero.medium.com/feed",
    ])
        assert.equal(
            await reader.resolve(link),
            "https://onezero.medium.com/feed",
            link,
        )
})

test("other feeds and other sites stay as they are", async () => {
    const { reader } = medium()
    for (const link of [
        "https://medium.com/feed/tag/programming",
        "https://medium.com/feed/netflix-techblog/tagged/java",
        "https://netflixtechblog.com/feed",
        "https://notmedium.com/feed",
    ])
        assert.equal(await reader.resolve(link), link)
})

test("a missing writer, a refusal and an unreadable answer each say so", async () => {
    await assert.rejects(
        medium().reader.resolve("https://medium.com/@nobody"),
        UnreadableProfile,
    )
    const limited = medium({
        [WRITER]: { status: 429, headers: { "retry-after": "60" } },
    }).reader
    for (const read of [
        () => limited.resolve("https://medium.com/@ev"),
        () => limited.fetch(WRITER),
    ])
        await assert.rejects(
            read,
            (error) =>
                error instanceof SourceUnavailable &&
                error.status === 429 &&
                error.retryAt! > Date.now(),
        )
    await assert.rejects(
        medium({ [WRITER]: "<html>Just a moment" }).reader.resolve(
            "https://medium.com/@ev",
        ),
        SourceUnavailable,
    )
    await assert.rejects(
        medium().reader.fetch("https://medium.com/feed/@nobody"),
        (error) => error instanceof SourceUnavailable && error.removed,
    )
})

test("a writer's Posts are whole articles, the same when polled and as older Posts", async () => {
    const { sources, reader } = medium()
    const feed = await reader.fetch(WRITER)
    assert.equal(feed.title, "Stories by Ev Williams on Medium")
    assert.equal(feed.kind, "posts")
    assert.match(feed.imageUrl!, /^https:\/\/cdn-images-1\.medium\.com\//)
    assert.equal(feed.items.length, 10)
    assert.equal(feed.items[0]!.id, "https://medium.com/p/0126fa5c6ce8")
    for (const item of feed.items) assert.match(item.content, /<p>/)

    const older = new RssOlderPosts(sources)
    assert.deepEqual(
        await olderPages((cursor) => older.readPage(WRITER, cursor)),
        [feed.items.map((item) => item.id)],
    )
})

test("a member-only article keeps the start Medium gives and the way to the rest", async () => {
    const { items } = await medium().reader.fetch(PUBLICATION)
    const paid = items[1]!
    assert.match(paid.contentSnippet, /^Using Python in a Jupyter notebook/)
    assert.match(paid.content, /Continue reading on Better Programming/)
})

test("a writer without articles has no Posts", async () => {
    const empty = recorded("medium/writer.xml").replace(
        /<item>[\s\S]*<\/item>/,
        "",
    )
    const { sources, reader } = medium({ [WRITER]: empty })
    assert.equal(await reader.resolve("https://medium.com/@ev"), WRITER)
    assert.deepEqual((await reader.fetch(WRITER)).items, [])
    assert.deepEqual(
        await new RssOlderPosts(sources).readPage(WRITER, undefined),
        {
            items: [],
        },
    )
})
