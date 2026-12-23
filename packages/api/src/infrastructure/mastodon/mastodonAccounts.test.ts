import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import { refreshSource } from "../../application/sources/refreshSource.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    PrivateProfile,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import { carriesShortPosts } from "../../domain/sources/sourceLink.js"
import {
    ACCOUNT_LINK,
    FIRST,
    HOST,
    mastodonSources,
    recorded,
    type Reply,
    SECOND,
} from "../../test/support/mastodonReplay.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import { loadRecorded } from "../../test/support/olderPostsLoad.js"
import { olderPostsReaders } from "../history/olderPostsReaders.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { RssOlderPosts } from "../rss/rssOlderPosts.js"

const LOOKUP = `${HOST}/api/v1/accounts/lookup`
const STATUSES = `${ACCOUNT_LINK}/statuses`
const NOT_FOUND: Reply = { status: 404, body: recorded("not-found.json") }

function sourceReader(extra?: Record<string, Reply>) {
    const sources = mastodonSources(extra)
    return { sources, reader: new RssFeedFetcher(sources) }
}

function olderPosts(extra?: Record<string, Reply>) {
    const reader = olderPostsReaders({
        fetchSource: mastodonSources(extra),
        log: { warn() {} },
    }).readerFor(ACCOUNT_LINK)
    assert.ok(reader)
    return reader
}

/** The one Post read from a status with these fields. */
async function read(status: object) {
    const { reader } = sourceReader({
        [STATUSES]: { body: [{ ...FIRST[0], card: null, ...status }] },
    })
    return (await reader.fetch(ACCOUNT_LINK)).items[0]
}

test("a profile link on any instance becomes a Source by the account's id", async () => {
    const { reader, sources } = sourceReader()
    for (const link of [
        `${HOST}/@Mastodon`,
        `${HOST}/@Mastodon/`,
        `${HOST}/users/Mastodon`,
        ACCOUNT_LINK,
    ])
        assert.equal(await reader.resolve(link), ACCOUNT_LINK)
    assert.equal(sources.calls[0]?.searchParams.get("acct"), "Mastodon")
    assert.equal(carriesShortPosts(ACCOUNT_LINK), true)
})

test("an account seen from another instance is followed on its own", async () => {
    const { reader } = sourceReader({
        "https://fosstodon.org/api/v1/accounts/lookup": {
            body: { ...recorded<object>("account.json"), id: "77" },
        },
    })
    assert.equal(
        await reader.resolve("https://fosstodon.org/@Mastodon@mastodon.social"),
        ACCOUNT_LINK,
    )
})

test("a look-alike link on a site that is not an instance stays an RSS link", async () => {
    const { reader } = sourceReader()
    assert.equal(
        await reader.resolve("https://blog.example/@writer"),
        "https://blog.example/@writer",
    )
    assert.equal(
        await reader.resolve(`${HOST}/@Mastodon.rss`),
        `${HOST}/@Mastodon.rss`,
    )
})

test("a YouTube handle is still a YouTube link", async () => {
    const { reader, sources } = sourceReader()
    await assert.rejects(reader.resolve("https://www.youtube.com/@brettcodes"))
    assert.equal(sources.calls[0]?.hostname, "www.youtube.com")
})

test("a missing account, and an instance closed to signed-out people, say so", async () => {
    await assert.rejects(
        sourceReader({ [LOOKUP]: NOT_FOUND }).reader.resolve(`${HOST}/@gone`),
        UnreadableProfile,
    )
    const closed: Reply = { status: 401, body: { error: "Sign in" } }
    await assert.rejects(
        sourceReader({ [LOOKUP]: closed }).reader.resolve(`${HOST}/@someone`),
        PrivateProfile,
    )
    await assert.rejects(
        sourceReader({ [STATUSES]: closed }).reader.fetch(ACCOUNT_LINK),
        PrivateProfile,
    )
})

test("polling gives the account's name, picture and its own Posts", async () => {
    const { reader, sources } = sourceReader()
    const feed = await reader.fetch(ACCOUNT_LINK)
    assert.equal(feed.title, "Mastodon")
    assert.equal(feed.kind, "posts")
    assert.match(feed.imageUrl ?? "", /^https:\/\/files\.mastodon\.social/)
    assert.deepEqual(
        feed.items.map((item) => item.id),
        FIRST.map((status) => status.uri),
    )
    assert.equal(feed.items[0]?.link, FIRST[0]!.url)
    assert.match(feed.items[0]?.content ?? "", /The City of Blois on Mastodon/)
    assert.ok(feed.items.some((item) => /<img /.test(item.content)))
    const query = sources.calls.find((url) =>
        url.pathname.endsWith("/statuses"),
    )!.searchParams
    assert.equal(query.get("exclude_reblogs"), "true")
    assert.equal(query.get("exclude_replies"), "true")
})

test("boosts and replies to other people are left out, own threads are kept", async () => {
    assert.equal(await read({ reblog: { id: "1" } }), undefined)
    assert.equal(await read({ in_reply_to_account_id: "42" }), undefined)
    assert.ok(await read({ in_reply_to_account_id: "13179" }))
})

test("the title and snippet are the text without its markup", async () => {
    const post = await read({
        content:
            '<p>Fish &amp; chips<br>tonight</p><p>See <a href="https://example.com/a"><span class="invisible">https://</span><span>example.com/a</span></a></p>',
    })
    assert.equal(post?.title, "Fish & chips")
    assert.equal(post?.contentSnippet, "tonight See https://example.com/a")
})

test("a content warning is the title, and nothing behind it shows in the list", async () => {
    const post = await read({
        spoiler_text: "Film ending",
        content: "<p>The boat sinks</p>",
    })
    assert.equal(post?.title, "Film ending")
    assert.equal(post?.contentSnippet, "")
    assert.match(post?.content ?? "", /Film ending.*The boat sinks/)
})

test("a sensitive picture is a link, not a picture", async () => {
    const media_attachments = [
        { type: "image", url: "https://files.example/a.jpg", description: "A" },
    ]
    const shown = await read({ media_attachments })
    assert.match(shown?.content ?? "", /<img src="https:\/\/files\.example/)
    const hidden = await read({ media_attachments, sensitive: true })
    assert.doesNotMatch(hidden?.content ?? "", /<img/)
    assert.match(
        hidden?.content ?? "",
        /href="https:\/\/files\.example\/a\.jpg"/,
    )
})

test("a quoted Post is shown under its author's name", async () => {
    const post = await read({
        quote: {
            state: "accepted",
            quoted_status: {
                url: "https://other.example/@ada/1",
                content: "<p>the quoted words</p>",
                account: { display_name: "Ada" },
            },
        },
    })
    assert.match(
        post?.content ?? "",
        /Ada.*<blockquote><p>the quoted words<\/p><\/blockquote>/,
    )
})

test("the whole history loads once, with the ids polling gives", async () => {
    const { store, run } = loadRecorded(ACCOUNT_LINK, mastodonSources())
    assert.equal(await run(), 3)
    const ids = [...FIRST, ...SECOND].map((status) => status.uri!)
    const stored = async () =>
        (await store.posts.listByLink(ACCOUNT_LINK)).map((post) => post.id)
    assert.deepEqual((await stored()).sort(), ids.sort())
    await refreshSource(ACCOUNT_LINK, {
        ...store,
        feeds: sourceReader().reader,
    })
    assert.equal((await stored()).length, ids.length)
})

test("an unreadable cursor fails at once, and a gone account is a failure", async () => {
    await assert.rejects(
        olderPosts().readPage(ACCOUNT_LINK, "a&b"),
        InvalidOlderPostsCursor,
    )
    // Retried, then unreachable (#99).
    await assert.rejects(
        olderPosts({ [STATUSES]: NOT_FOUND }).readPage(ACCOUNT_LINK, undefined),
        SourceUnavailable,
    )
})

test("a page that repeats the one before it ends the history", async () => {
    const last = FIRST.at(-1)!.id!
    const page = await olderPosts({
        [`${STATUSES}#${last}`]: { body: FIRST },
    }).readPage(ACCOUNT_LINK, last)
    assert.equal(page.next, undefined)
})

test("a gone account, a rate limit and unreadable data are that Source's refresh error", async () => {
    const failure = async (extra: Record<string, Reply>) => {
        const store = memoryRepositories()
        await assert.rejects(
            refreshSource(ACCOUNT_LINK, {
                ...store,
                feeds: sourceReader(extra).reader,
            }),
            SourceUnavailable,
        )
        return (await store.sources.findByLink(ACCOUNT_LINK))!.refresh.state
    }
    assert.equal((await failure({ [ACCOUNT_LINK]: NOT_FOUND })).removed, true)
    assert.equal(
        (await failure({ [STATUSES]: { status: 429 } })).removed,
        false,
    )
    assert.equal((await failure({ [STATUSES]: { body: {} } })).removed, false)
    assert.equal(
        (await failure({ [STATUSES]: { body: "<html>" } })).removed,
        false,
    )
})

test("the summary is plain text that never repeats the title", async () => {
    assert.equal((await read({ content: "<p>hello</p>" }))?.summary, "")
    assert.equal(
        (await read({ content: "<p>One</p><p>two &lt;3</p>" }))?.summary,
        "two <3",
    )
})

test("a Post's own picture is its image, unless it is behind a warning", async () => {
    const image = "https://files.example/a.jpg"
    const media_attachments = [{ type: "image", url: image }]
    assert.equal((await read({ media_attachments }))?.imageUrl, image)
    assert.equal(
        (await read({ card: { url: "https://a.example/", image } }))?.imageUrl,
        image,
    )
    for (const warned of [{ sensitive: true }, { spoiler_text: "Spider" }]) {
        const post = await read({ media_attachments, ...warned })
        assert.equal(post?.imageUrl, undefined)
        // A list row falls back to the first picture in the content.
        assert.doesNotMatch(post?.content ?? "", /<img/)
    }
})

test("an account's RSS feed followed before is still read as RSS", () => {
    const readers = olderPostsReaders({
        fetchSource: mastodonSources(),
        log: { warn() {} },
    })
    for (const link of [`${HOST}/@Mastodon.rss`, `${HOST}/@Mastodon`])
        assert.ok(readers.readerFor(link) instanceof RssOlderPosts)
})

test("a picture put behind a warning after it was stored goes away", async () => {
    const media_attachments = [
        { type: "image", url: "https://files.example/a.jpg" },
    ]
    assert.equal((await read({ media_attachments }))?.imageWithheld, undefined)
    const warned = await read({ media_attachments, sensitive: true })
    assert.equal(warned?.imageWithheld, true)
})
