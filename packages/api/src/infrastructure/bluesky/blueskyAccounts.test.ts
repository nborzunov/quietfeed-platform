import assert from "node:assert/strict"
import { test } from "node:test"
import { messages as m } from "../i18n/en.js"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import { refreshSource } from "../../application/sources/refreshSource.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    InvalidProfileLink,
    PrivateProfile,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import {
    ACCOUNT_LINK,
    blueskySources,
    DID,
    FIRST,
    recorded,
    SECOND,
    type Reply,
} from "../../test/support/blueskyReplay.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { testStorage } from "../../test/support/testStorage.js"
import { loadRecorded } from "../../test/support/olderPostsLoad.js"
import { olderPostsReaders } from "../history/olderPostsReaders.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"

const MISSING: Reply = { status: 400, body: recorded("profile-missing.json") }
const PRIVATE: Reply = {
    body: {
        ...recorded<object>("profile.json"),
        labels: [{ src: DID, val: "!no-unauthenticated" }],
    },
}

function sourceReader(extra?: Record<string, Reply>) {
    const sources = blueskySources(extra)
    return { sources, reader: new RssFeedFetcher(sources) }
}

function olderPosts(extra?: Record<string, Reply>) {
    const reader = olderPostsReaders({
        fetchSource: blueskySources(extra),
        log: { warn() {} },
    }).readerFor(ACCOUNT_LINK)
    assert.ok(reader)
    return reader
}

/** The first page with one more item in front. */
function feedWith(item: object): Record<string, Reply> {
    return { feed: { body: { ...FIRST, feed: [item, ...FIRST.feed] } } }
}

test("a profile link becomes a Source that a renamed handle keeps", async () => {
    const { reader, sources } = sourceReader()
    for (const link of [
        "https://bsky.app/profile/bsky.app",
        "https://bsky.app/profile/bsky.app/",
        "https://bsky.app/profile/bsky.app/rss?ref=share",
        ACCOUNT_LINK,
    ])
        assert.equal(await reader.resolve(link), ACCOUNT_LINK)
    assert.equal(sources.calls[0]?.searchParams.get("actor"), "bsky.app")
})

test("a Bluesky link that is not a profile is refused", async () => {
    const { reader, sources } = sourceReader()
    for (const link of [
        "https://bsky.app/",
        "https://bsky.app/profile/bsky.app/post/3n4xmoj7k2c26",
        "https://bsky.app/profile/not a handle",
        "https://bsky.app/starter-pack/bsky.app/abc",
    ])
        await assert.rejects(reader.resolve(link), InvalidProfileLink)
    assert.equal(sources.calls.length, 0)
})

test("a missing account, and one closed to signed-out people, say so", async () => {
    await assert.rejects(
        sourceReader({ profile: MISSING }).reader.resolve(
            "https://bsky.app/profile/gone.example",
        ),
        UnreadableProfile,
    )
    await assert.rejects(
        sourceReader({ profile: PRIVATE }).reader.resolve(ACCOUNT_LINK),
        PrivateProfile,
    )
})

test("polling gives the account's name, picture and its own Posts", async () => {
    const feed = await sourceReader().reader.fetch(ACCOUNT_LINK)
    assert.equal(feed.title, "Bluesky")
    assert.equal(feed.kind, "posts")
    assert.match(feed.imageUrl ?? "", /^https:\/\/cdn\.bsky\.app\/img\/avatar/)
    assert.equal(feed.items.length, FIRST.feed.length)
    const [external, video, images, ownReply] = feed.items
    const rkey = FIRST.feed[0]!.post.uri.split("/").at(-1)
    assert.equal(external?.id, FIRST.feed[0]!.post.uri)
    assert.equal(external?.link, `${ACCOUNT_LINK}/post/${rkey}`)
    assert.match(external?.content ?? "", /href="https:\/\/atmochi\.pet/)
    assert.equal(video?.title, "Post editing is here in beta!")
    assert.match(video?.contentSnippet ?? "", /^Now you have five minutes/)
    assert.match(video?.content ?? "", /<img [^>]*src="https:\/\/video\.bsky/)
    assert.match(images?.content ?? "", /<img [^>]*width="\d+"/)
    assert.ok(ownReply, "the account's own thread is kept")
})

test("reposts and replies to other people are left out", async () => {
    const [post] = FIRST.feed
    const other = "at://did:plc:someoneelse/app.bsky.feed.post/3abc"
    const repost = {
        ...post,
        post: { ...post!.post, uri: other },
        reason: { $type: "app.bsky.feed.defs#reasonRepost" },
    }
    const reply = {
        post: {
            ...post!.post,
            uri: `at://${DID}/app.bsky.feed.post/3reply`,
            record: {
                ...post!.post.record,
                reply: { root: { uri: other }, parent: { uri: other } },
            },
        },
    }
    for (const item of [repost, reply]) {
        const feed = await sourceReader(feedWith(item)).reader.fetch(
            ACCOUNT_LINK,
        )
        assert.equal(feed.items.length, FIRST.feed.length)
    }
})

test("text is escaped, and its links are placed by UTF-8 bytes", async () => {
    const text = "héllo <b>👋</b> example.com/a"
    const start = Buffer.byteLength(text.slice(0, text.indexOf("example")))
    const feature = (uri: string) => ({
        index: { byteStart: start, byteEnd: Buffer.byteLength(text) },
        features: [{ $type: "app.bsky.richtext.facet#link", uri }],
    })
    const read = async (uri: string) => {
        const { reader } = sourceReader(
            feedWith({
                post: {
                    ...FIRST.feed[0]!.post,
                    uri: `at://${DID}/app.bsky.feed.post/3text`,
                    embed: undefined,
                    record: {
                        ...FIRST.feed[0]!.post.record,
                        text,
                        facets: [feature(uri)],
                    },
                },
            }),
        )
        return (await reader.fetch(ACCOUNT_LINK)).items[0]?.content
    }
    assert.equal(
        await read("https://example.com/a?b=1&c=2"),
        '<p>héllo &lt;b&gt;👋&lt;/b&gt; <a href="https://example.com/a?b=1&amp;c=2">example.com/a</a></p>',
    )
    assert.equal(
        await read("javascript:alert(1)"),
        "<p>héllo &lt;b&gt;👋&lt;/b&gt; example.com/a</p>",
    )
})

test("a quoted Post is shown, unless its author hides it from signed-out people", async () => {
    const quote = (labels: object[]) => ({
        post: {
            ...FIRST.feed[0]!.post,
            uri: `at://${DID}/app.bsky.feed.post/3quote`,
            embed: {
                $type: "app.bsky.embed.record#view",
                record: {
                    $type: "app.bsky.embed.record#viewRecord",
                    uri: "at://did:plc:quoted/app.bsky.feed.post/3q",
                    author: {
                        did: "did:plc:quoted",
                        handle: "quoted.example",
                        displayName: "Quoted Person",
                        labels,
                    },
                    value: { text: "the quoted words" },
                },
            },
        },
    })
    const read = async (labels: object[]) =>
        (await sourceReader(feedWith(quote(labels))).reader.fetch(ACCOUNT_LINK))
            .items[0]?.content ?? ""
    assert.match(
        await read([]),
        /Quoted Person.*<blockquote><p>the quoted words<\/p><\/blockquote>/,
    )
    const hidden = await read([{ val: "!no-unauthenticated" }])
    assert.doesNotMatch(hidden, /the quoted words|Quoted Person/)
    assert.match(hidden, /bsky\.app\/profile\/did:plc:quoted\/post\/3q/)
})

test("a Post without words is titled by its picture's description", async () => {
    const wordless = (alt: string) =>
        feedWith({
            post: {
                ...FIRST.feed[0]!.post,
                uri: `at://${DID}/app.bsky.feed.post/3image`,
                record: { ...FIRST.feed[0]!.post.record, text: "", facets: [] },
                embed: {
                    $type: "app.bsky.embed.images#view",
                    images: [{ fullsize: "https://cdn.bsky.app/a.jpg", alt }],
                },
            },
        })
    const title = async (alt: string) =>
        (await sourceReader(wordless(alt)).reader.fetch(ACCOUNT_LINK)).items[0]
            ?.title
    assert.equal(await title("A pink sunset"), "A pink sunset")
    assert.equal(await title(""), m.socialPost.photo)
})

test("the whole history loads once: read, and with the ids polling gives", async () => {
    const { store, run } = await loadRecorded(ACCOUNT_LINK, blueskySources())
    assert.equal(await run(), 3)
    const stored = await store.posts.listByLink(ACCOUNT_LINK)
    const ids = [...FIRST.feed, ...SECOND.feed].map((item) => item.post.uri)
    assert.deepEqual(stored.map((post) => post.id).sort(), ids.sort())
    const { reader } = sourceReader()
    await refreshSource(ACCOUNT_LINK, {
        ...featuresOff,
        ...store,
        feeds: reader,
    })
    assert.equal(
        (await store.posts.listByLink(ACCOUNT_LINK)).length,
        ids.length,
    )
})

test("a page of nothing but reposts carries on to the next page", async () => {
    const page = await olderPosts({
        feed: { body: { feed: [], cursor: FIRST.cursor } },
    }).readPage(ACCOUNT_LINK, undefined)
    assert.deepEqual(page, { items: [], next: FIRST.cursor })
})

test("a cursor that repeats itself ends the history", async () => {
    const page = await olderPosts({
        [`feed:${FIRST.cursor}`]: { body: { ...SECOND, cursor: FIRST.cursor } },
    }).readPage(ACCOUNT_LINK, FIRST.cursor)
    assert.equal(page.next, undefined)
})

test("an unreadable cursor fails at once, and a gone account is a failure", async () => {
    await assert.rejects(
        olderPosts().readPage(ACCOUNT_LINK, "garbage"),
        InvalidOlderPostsCursor,
    )
    // Retried, then unreachable (#99): it may only be deactivated for a while.
    await assert.rejects(
        olderPosts({ feed: MISSING }).readPage(ACCOUNT_LINK, undefined),
        SourceUnavailable,
    )
})

test("a gone account, a rate limit and unreadable data are that Source's refresh error", async () => {
    const failure = async (extra: Record<string, Reply>) => {
        const store = await testStorage()
        await assert.rejects(
            refreshSource(ACCOUNT_LINK, {
                ...featuresOff,
                ...store,
                feeds: sourceReader(extra).reader,
            }),
            SourceUnavailable,
        )
        return (await store.sources.findByLink(ACCOUNT_LINK))!.refresh.state
    }
    assert.equal((await failure({ profile: MISSING })).removed, true)
    const limited = await failure({
        feed: { status: 429, headers: { "retry-after": "600" } },
    })
    assert.ok((limited.retryAt ?? 0) > Date.now() + 500_000)
    assert.equal(limited.removed, false)
    assert.equal((await failure({ feed: { body: "<html>" } })).removed, false)
    assert.equal((await failure({ feed: { body: {} } })).removed, false)
})

test("shutting down stops a page without calling it a failure", async () => {
    const stop = new AbortController()
    stop.abort(new Error("shutting down"))
    await assert.rejects(
        olderPosts().readPage(ACCOUNT_LINK, undefined, {
            signal: stop.signal,
        }),
        /shutting down/,
    )
})
