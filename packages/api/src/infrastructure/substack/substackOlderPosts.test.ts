import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import { fetchedPost } from "../../application/feeds/fetchedPost.js"
import { parsePublicationDate } from "../../domain/posts/post.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { loadRecorded } from "../../test/support/olderPostsLoad.js"
import {
    archivePage,
    recordedJson,
    recordedSources,
    recordedText,
    type Reply,
    SUBSTACK_ARCHIVE,
    SUBSTACK_DOMAIN_ARCHIVE,
    SUBSTACK_DOMAIN_FEED,
    SUBSTACK_FEED,
} from "../../test/support/rssReplay.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { RssOlderPosts } from "../rss/rssOlderPosts.js"
import {
    NotSubstackArchive,
    substackArchiveEndpoint,
    UnreadableSubstackArchive,
} from "./substackArchive.js"

type RecordedArchive = {
    posts: {
        canonical_url: string
        title: string
        audience: string
        type: string
        post_date: string
        cover_image: string | null
    }[]
    nextCursor: string | null
}

const pageOne = recordedJson<RecordedArchive>("substack-archive-1.json")
const pageTwo = recordedJson<RecordedArchive>("substack-archive-2.json")
const lastPage = recordedJson<RecordedArchive>("substack-archive-last.json")
const domainPage = recordedJson<RecordedArchive>(
    "substack-domain-archive-1.json",
)
const urlsOf = (page: RecordedArchive) =>
    page.posts.map((post) => post.canonical_url)

/** The archive answering `after` with the recorded last page. */
const LAST_AFTER = (after: string) => ({
    [archivePage(SUBSTACK_ARCHIVE, after)]: {
        body: recordedText("substack-archive-last.json"),
        headers: { "content-type": "application/json" },
    },
})

/** The feed without its generator line. */
const withoutGenerator = (rssLink: string, file: string) => ({
    [rssLink]: {
        body: recordedText(file).replace(/<generator>[^<]*<\/generator>/, ""),
    },
})

test("a Substack pages through its archive, 25 posts per page, newest first, by the archive's cursor", async () => {
    const sources = recordedSources()
    const reader = new RssOlderPosts(sources)

    const first = await reader.readPage(SUBSTACK_FEED, undefined)
    assert.deepEqual(
        first.items.map((item) => item.id),
        urlsOf(pageOne),
    )
    assert.ok(first.next)

    const second = await reader.readPage(SUBSTACK_FEED, first.next)
    assert.deepEqual(
        second.items.map((item) => item.id),
        urlsOf(pageTwo),
    )
    assert.ok(second.next)
    assert.deepEqual(
        sources.urls.filter((url) => url.includes("/api/v1/archive")),
        [
            archivePage(SUBSTACK_ARCHIVE),
            archivePage(SUBSTACK_ARCHIVE, pageOne.nextCursor!),
        ],
    )
})

test("the archive's last page (no next cursor) ends the load", async () => {
    const reader = new RssOlderPosts(
        recordedSources(LAST_AFTER(pageOne.nextCursor!)),
    )
    const first = await reader.readPage(SUBSTACK_FEED, undefined)
    const last = await reader.readPage(SUBSTACK_FEED, first.next)
    assert.deepEqual(
        last.items.map((item) => item.id),
        urlsOf(lastPage),
    )
    assert.equal(last.next, undefined)
})

test("older Posts get the ids polling gives the same posts from the feed, on *.substack.com and a custom domain", async () => {
    for (const [feed, page] of [
        [SUBSTACK_FEED, pageOne],
        [SUBSTACK_DOMAIN_FEED, domainPage],
    ] as const) {
        const polled = await new RssFeedFetcher(recordedSources()).fetch(feed)
        const older = await new RssOlderPosts(recordedSources()).readPage(
            feed,
            undefined,
        )
        assert.equal(polled.items.length, 20)
        const olderIds = new Set(older.items.map((item) => item.id))
        for (const item of polled.items)
            assert.ok(olderIds.has(item.id), `${item.id} on ${feed}`)
        assert.deepEqual(
            older.items.map((item) => item.id),
            urlsOf(page),
        )
    }
})

test("posts get the titles, links, dates and cover images polling gives them, paywalled ones too, a podcast its episode's cover", async () => {
    const polled = await new RssFeedFetcher(recordedSources()).fetch(
        SUBSTACK_DOMAIN_FEED,
    )
    const older = await new RssOlderPosts(recordedSources()).readPage(
        SUBSTACK_DOMAIN_FEED,
        undefined,
    )
    const paywalled = new Set(
        domainPage.posts
            .filter((post) => post.audience === "only_paid")
            .map((post) => post.canonical_url),
    )
    assert.ok(paywalled.size > 10, "the recording has paywalled posts")
    const podcasts = new Set(
        domainPage.posts
            .filter((post) => post.type === "podcast")
            .map((post) => post.canonical_url),
    )
    const byId = new Map(older.items.map((item) => [item.id, item]))
    for (const polledItem of polled.items) {
        const item = byId.get(polledItem.id)!
        assert.equal(item.title, polledItem.title)
        assert.equal(item.link, polledItem.link)
        // A podcast's feed enclosure is its audio, so polling falls back to
        // the publication's logo where the archive has the episode's cover.
        if (!podcasts.has(item.id))
            assert.equal(item.imageUrl, polledItem.imageUrl, item.id)
        // The feed's dates are to the second, the archive's to the millisecond.
        const at = parsePublicationDate(item.pubDate)!.getTime()
        assert.equal(
            Math.floor(at / 1000) * 1000,
            parsePublicationDate(polledItem.pubDate)?.getTime(),
            item.id,
        )
    }
    for (const item of older.items.filter((item) => paywalled.has(item.id))) {
        assert.ok(item.title, item.id)
        assert.ok(item.imageUrl, item.id)
    }
})

test("a Substack on its own domain is recognised by the feed's generator, *.substack.com by its host", async () => {
    const custom = recordedSources(
        withoutGenerator(SUBSTACK_DOMAIN_FEED, "substack-domain-feed.xml"),
    )
    const plain = await new RssOlderPosts(custom).readPage(
        SUBSTACK_DOMAIN_FEED,
        undefined,
    )
    assert.equal(plain.next, undefined)
    assert.equal(plain.items.length, 20)
    assert.ok(!custom.urls.some((url) => url.includes("/api/v1/archive")))

    const hosted = recordedSources(
        withoutGenerator(SUBSTACK_FEED, "substack-feed.xml"),
    )
    const archived = await new RssOlderPosts(hosted).readPage(
        SUBSTACK_FEED,
        undefined,
    )
    assert.equal(archived.items.length, 25)
    assert.ok(archived.next)

    const domain = await new RssOlderPosts(recordedSources()).readPage(
        SUBSTACK_DOMAIN_FEED,
        undefined,
    )
    assert.deepEqual(
        domain.items.map((item) => item.id),
        urlsOf(domainPage),
    )
    assert.ok(domain.next)
})

test("only a publication's main feed is paged, through the archive on the feed's own host", () => {
    const at = (rssLink: string, generator?: string) =>
        substackArchiveEndpoint(rssLink, generator)?.endpoint
    assert.equal(at(SUBSTACK_FEED), SUBSTACK_ARCHIVE)
    assert.equal(at("https://simonw.substack.com/feed/"), SUBSTACK_ARCHIVE)
    assert.equal(at(SUBSTACK_DOMAIN_FEED, "Substack"), SUBSTACK_DOMAIN_ARCHIVE)
    assert.equal(at(SUBSTACK_DOMAIN_FEED), undefined)
    assert.equal(at(SUBSTACK_DOMAIN_FEED, "WordPress 6.9"), undefined)
    assert.equal(
        substackArchiveEndpoint(SUBSTACK_DOMAIN_FEED, "Substack")?.byHost,
        false,
    )
    assert.equal(
        substackArchiveEndpoint(SUBSTACK_FEED, undefined)?.byHost,
        true,
    )
    // Substack's podcast feeds and its own hosts are no publication.
    assert.equal(
        at("https://api.substack.com/feed/podcast/12345.rss"),
        undefined,
    )
    assert.equal(at("https://api.substack.com/feed"), undefined)
    assert.equal(at("https://substack.com/feed"), undefined)
    assert.equal(at("https://a.b.substack.com/feed"), undefined)
    assert.equal(at("https://simonw.substack.com/podcast/feed"), undefined)
    assert.equal(at("https://simonw.substack.com/feed?section=x"), undefined)
    assert.equal(
        at("https://simonw.substack.com/feed?utm_source=x"),
        SUBSTACK_ARCHIVE,
    )
})

test("a feed naming another publication as its site still reads the archive on its own host", async () => {
    const xml = recordedText("substack-domain-feed.xml").replace(
        "<link>https://www.slowboring.com</link>",
        "<link>https://simonw.substack.com</link>",
    )
    const sources = recordedSources({ [SUBSTACK_DOMAIN_FEED]: { body: xml } })
    const page = await new RssOlderPosts(sources).readPage(
        SUBSTACK_DOMAIN_FEED,
        undefined,
    )
    assert.deepEqual(
        page.items.map((item) => item.id),
        urlsOf(domainPage),
    )
    assert.ok(!sources.urls.some((url) => url.startsWith(SUBSTACK_ARCHIVE)))
})

test("JSON that is no archive page finishes a custom domain with its feed and is retried on *.substack.com; a challenge page is retried on both", async () => {
    const other = {
        body: '{"error":"not found"}',
        headers: { "content-type": "application/json" },
    }
    const custom = await new RssOlderPosts(
        recordedSources({ [archivePage(SUBSTACK_DOMAIN_ARCHIVE)]: other }),
    ).readPage(SUBSTACK_DOMAIN_FEED, undefined)
    assert.equal(custom.items.length, 20)
    assert.equal(custom.next, undefined)
    await assert.rejects(
        new RssOlderPosts(
            recordedSources({ [archivePage(SUBSTACK_ARCHIVE)]: other }),
        ).readPage(SUBSTACK_FEED, undefined),
        NotSubstackArchive,
    )
    for (const reply of [
        {
            body: "<html>Just a moment…</html>",
            headers: { "content-type": "text/html" },
        },
        { body: "" },
    ])
        for (const [feed, archive] of [
            [SUBSTACK_FEED, SUBSTACK_ARCHIVE],
            [SUBSTACK_DOMAIN_FEED, SUBSTACK_DOMAIN_ARCHIVE],
        ] as const)
            await assert.rejects(
                new RssOlderPosts(
                    recordedSources({ [archivePage(archive)]: reply }),
                ).readPage(feed, undefined),
                UnreadableSubstackArchive,
            )
})

test("a load stores each post once, including what polling stored, up to the archive's end", async () => {
    const { store, run } = loadRecorded(
        SUBSTACK_FEED,
        recordedSources(LAST_AFTER(pageOne.nextCursor!)),
    )
    const polled = await new RssFeedFetcher(recordedSources()).fetch(
        SUBSTACK_FEED,
    )
    await store.posts.saveAll(
        polled.items.map((item) => fetchedPost(SUBSTACK_FEED, item)),
    )

    assert.equal(await run(), 2)
    const history = await store.sourceHistories.find(SUBSTACK_FEED)
    assert.equal(history?.state, "complete")
    const stored = await store.posts.listByLink(SUBSTACK_FEED)
    assert.equal(stored.length, pageOne.posts.length + lastPage.posts.length)
    assert.equal(new Set(stored.map((post) => post.id)).size, stored.length)
})

test("the cap stops a Substack's load", async () => {
    const { store, run } = loadRecorded(SUBSTACK_FEED, recordedSources(), 30)
    assert.equal(await run(), 2)
    const history = await store.sourceHistories.find(SUBSTACK_FEED)
    assert.equal(history?.state, "capped")
    assert.equal((await store.posts.listByLink(SUBSTACK_FEED)).length, 30)
})

test("a feed guid written differently from the archive's URL keeps its polled id on every archive page", async () => {
    // The feed names its newest post and a post on page 2 by the bare host.
    const bare = (url: string) => url.replace("https://", "http://www.")
    const newest = pageOne.posts[0]!.canonical_url
    const older = pageTwo.posts[3]!.canonical_url
    const xml = recordedText("substack-feed.xml")
        .replace(
            `<guid isPermaLink="false">${newest}</guid>`,
            `<guid isPermaLink="false">${bare(newest)}</guid>`,
        )
        .replace(
            "</channel>",
            `<item><title>Older</title><link>${older}</link><guid isPermaLink="false">${bare(older)}</guid><pubDate>Mon, 01 Jun 2026 00:00:00 GMT</pubDate></item></channel>`,
        )
    const reader = new RssOlderPosts(
        recordedSources({ [SUBSTACK_FEED]: { body: xml } }),
    )
    const first = await reader.readPage(SUBSTACK_FEED, undefined)
    assert.equal(first.items[0]!.id, bare(newest))
    const second = await reader.readPage(SUBSTACK_FEED, first.next)
    assert.equal(second.items[3]!.id, bare(older))
    assert.equal(second.items[4]!.id, pageTwo.posts[4]!.canonical_url)
})

test("a publication with no archive there finishes with its feed", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            [archivePage(SUBSTACK_ARCHIVE)]: { status: 404 },
        }),
    )
    const page = await reader.readPage(SUBSTACK_FEED, undefined)
    assert.equal(page.items.length, 20)
    assert.equal(page.next, undefined)
})

test("archive failures that may pass go through the job's retries", async () => {
    for (const reply of [
        { status: 503 },
        { status: 429, headers: { "retry-after": "60" } },
        { status: 403, body: "<html>challenge</html>" },
    ]) {
        const reader = new RssOlderPosts(
            recordedSources({ [archivePage(SUBSTACK_ARCHIVE)]: reply }),
        )
        await assert.rejects(
            reader.readPage(SUBSTACK_FEED, undefined),
            (error) =>
                error instanceof SourceUnavailable &&
                error.status === reply.status,
        )
    }
    const challenge = new RssOlderPosts(
        recordedSources({
            [archivePage(SUBSTACK_ARCHIVE)]: {
                body: "<html>challenge</html>",
                headers: { "content-type": "text/html" },
            },
        }),
    )
    await assert.rejects(
        challenge.readPage(SUBSTACK_FEED, undefined),
        UnreadableSubstackArchive,
    )
    const cut = new RssOlderPosts(
        recordedSources({
            [archivePage(SUBSTACK_ARCHIVE)]: {
                body: '{"posts":[{"canonical_url":',
                headers: { "content-type": "application/json" },
            },
        }),
    )
    await assert.rejects(
        cut.readPage(SUBSTACK_FEED, undefined),
        UnreadableSubstackArchive,
    )
})

test("a stored cursor the archive refuses (400, JSON that is no archive page) or a publication gone fails the load; a challenge, a rate limit or a 5xx on it is retried", async () => {
    const after = pageOne.nextCursor!
    const first = await new RssOlderPosts(recordedSources()).readPage(
        SUBSTACK_FEED,
        undefined,
    )
    const read = (reply: Reply) =>
        new RssOlderPosts(
            recordedSources({ [archivePage(SUBSTACK_ARCHIVE, after)]: reply }),
        ).readPage(SUBSTACK_FEED, first.next)
    for (const reply of [
        { status: 400, body: '{"error":""}' },
        { status: 404 },
        { status: 410 },
    ])
        await assert.rejects(read(reply), InvalidOlderPostsCursor)
    for (const reply of [
        { status: 401 },
        { status: 403, body: "<html>challenge</html>" },
        { status: 429 },
        { status: 502 },
    ])
        await assert.rejects(
            read(reply),
            (error) =>
                error instanceof SourceUnavailable &&
                error.status === reply.status,
        )
    // An archive that answers a stored cursor with JSON that is no archive
    // page has changed: refused, as a REST cursor is, so the load can start
    // again. A page or an empty answer is a challenge: retried.
    await assert.rejects(
        read({ status: 200, body: '{"error":"gone"}' }),
        InvalidOlderPostsCursor,
    )
    for (const reply of [
        { status: 200, body: "<html>Just a moment…</html>" },
        { status: 200, body: "" },
    ])
        await assert.rejects(read(reply), UnreadableSubstackArchive)
})

test("an archive answering with the cursor it was given ends there", async () => {
    const after = pageOne.nextCursor!
    const first = await new RssOlderPosts(recordedSources()).readPage(
        SUBSTACK_FEED,
        undefined,
    )
    const reader = new RssOlderPosts(
        recordedSources({
            [archivePage(SUBSTACK_ARCHIVE, after)]: {
                body: JSON.stringify({ ...pageTwo, nextCursor: after }),
            },
        }),
    )
    const page = await reader.readPage(SUBSTACK_FEED, first.next)
    assert.equal(page.items.length, 25)
    assert.equal(page.next, undefined)
})

test("a stored Substack cursor that is not one is refused", async () => {
    const reader = new RssOlderPosts(recordedSources())
    for (const cursor of [
        JSON.stringify({ via: "substack", endpoint: SUBSTACK_ARCHIVE }),
        JSON.stringify({
            via: "substack",
            endpoint: "file:///etc/passwd",
            after: "x",
        }),
        JSON.stringify({
            via: "substack",
            endpoint: SUBSTACK_ARCHIVE,
            after: "",
        }),
    ])
        await assert.rejects(
            reader.readPage(SUBSTACK_FEED, cursor),
            InvalidOlderPostsCursor,
        )
})
