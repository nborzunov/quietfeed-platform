import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeHTML } from "entities"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import { fetchedPost } from "../../application/feeds/fetchedPost.js"
import {
    loadOlderPostsPage,
    type OlderPostsDeps,
    type OlderPostsPageJob,
} from "../../application/sources/olderPosts.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { Source } from "../../domain/sources/source.js"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import {
    BLOG_FEED,
    PODCAST_FEED,
    postsPage,
    recordedJson,
    recordedSources,
    recordedText,
    WORDPRESS_FEED,
    WORDPRESS_POSTS,
} from "../../test/support/rssReplay.js"
import { olderPostsReaders } from "../history/olderPostsReaders.js"
import { RssFeedFetcher } from "./rssFeedFetcher.js"
import { RssOlderPosts } from "./rssOlderPosts.js"
import { parseRssFeed } from "./rssFeed.js"
import {
    isUnderHome,
    UnreadableWordPressPosts,
    wordpressPostsEndpoints,
} from "../wordpress/wordpressPosts.js"

type RecordedPost = {
    guid: { rendered: string }
    link: string
    date_gmt: string
    title: { rendered: string }
}

const restPageOne = recordedJson<RecordedPost[]>("wordpress-posts-page-1.json")
const restPageTwo = recordedJson<RecordedPost[]>("wordpress-posts-page-2.json")
const RECORDED_TOTAL_PAGES = 12
/** The id polling gives a post: the feed's guid, with its entities read. */
const idOf = (post: RecordedPost) => decodeHTML(post.guid.rendered)

/** The recorded WordPress feed with its REST API closed, as many blogs run it. */
const REST_CLOSED = Object.fromEntries(
    [
        WORDPRESS_POSTS,
        "https://wordpress.org/news/?rest_route=/wp/v2/posts",
    ].map((endpoint) => [
        postsPage(endpoint, 1),
        {
            status: 401,
            body: '{"code":"rest_cannot_access"}',
            headers: { "content-type": "application/json" },
        },
    ]),
)

/** The recorded WordPress feed without its generator line. */
const FEED_WITHOUT_GENERATOR = {
    [WORDPRESS_FEED]: {
        body: recordedText("wordpress-feed.xml").replace(
            /<generator>[^<]*<\/generator>/,
            "",
        ),
    },
}

test("a WordPress blog pages through its REST API, 100 posts per page, newest first", async () => {
    const sources = recordedSources()
    const reader = new RssOlderPosts(sources)

    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(first.items.length, 100)
    assert.deepEqual(
        first.items.map((item) => item.id),
        restPageOne.map(idOf),
    )
    assert.ok(first.next)

    const second = await reader.readPage(WORDPRESS_FEED, first.next)
    assert.deepEqual(
        second.items.map((item) => item.id),
        restPageTwo.map(idOf),
    )
    assert.ok(second.next, `${RECORDED_TOTAL_PAGES} pages were recorded`)
    assert.deepEqual(
        sources.urls.filter((url) => url.includes("/wp-json/")),
        [postsPage(WORDPRESS_POSTS, 1), postsPage(WORDPRESS_POSTS, 2)],
    )
})

test("the REST API's last page ends the load", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 2)]: {
                body: recordedText("wordpress-posts-page-2.json"),
                headers: {
                    "content-type": "application/json",
                    "x-wp-totalpages": "2",
                },
            },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const last = await reader.readPage(WORDPRESS_FEED, first.next)
    assert.equal(last.items.length, restPageTwo.length)
    assert.equal(last.next, undefined)
})

/** A stored REST cursor at `page`, as the load left it. */
async function restCursorAt(page: number): Promise<string> {
    const first = await new RssOlderPosts(recordedSources()).readPage(
        WORDPRESS_FEED,
        undefined,
    )
    return JSON.stringify({ ...JSON.parse(first.next!), page })
}

const PAST_END = {
    status: 400,
    body: recordedText("wordpress-posts-past-end.json"),
    headers: { "content-type": "application/json" },
}

test("a REST page past the end (posts deleted meanwhile, pages of them) is a last, empty page", async () => {
    // The load was at page 5; since then the blog shrank to 2 pages.
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: recordedText("wordpress-posts-page-1.json"),
                headers: {
                    "content-type": "application/json",
                    "x-wp-totalpages": "2",
                },
            },
            [postsPage(WORDPRESS_POSTS, 4)]: PAST_END,
            [postsPage(WORDPRESS_POSTS, 5)]: PAST_END,
        }),
    )
    assert.deepEqual(
        await reader.readPage(WORDPRESS_FEED, await restCursorAt(5)),
        {
            items: [],
        },
    )
})

test("a 400 on a REST page the blog still has (a firewall, a proxy) goes through the job's retries, not the end", async () => {
    // Page 1 says 12 pages; a host may serve fewer than 100 per page.
    for (const body of [
        recordedText("wordpress-posts-page-1.json"),
        JSON.stringify(restPageOne.slice(0, 50)),
    ]) {
        const reader = new RssOlderPosts(
            recordedSources({
                [postsPage(WORDPRESS_POSTS, 1)]: {
                    body,
                    headers: {
                        "content-type": "application/json",
                        "x-wp-totalpages": "12",
                    },
                },
                [postsPage(WORDPRESS_POSTS, 3)]: {
                    status: 400,
                    body: "Bad Request",
                },
            }),
        )
        await assert.rejects(
            reader.readPage(WORDPRESS_FEED, await restCursorAt(3)),
            (error) =>
                error instanceof SourceUnavailable && error.status === 400,
        )
    }
})

test("without X-WP-TotalPages a 400 on a REST page is WordPress's own end, whatever the page before holds", async () => {
    for (const before of [restPageOne.slice(0, 60), restPageOne]) {
        const reader = new RssOlderPosts(
            recordedSources({
                [postsPage(WORDPRESS_POSTS, 1)]: {
                    body: JSON.stringify(restPageOne),
                    headers: { "content-type": "application/json" },
                },
                [postsPage(WORDPRESS_POSTS, 2)]: {
                    body: JSON.stringify(before),
                    headers: { "content-type": "application/json" },
                },
                [postsPage(WORDPRESS_POSTS, 3)]: PAST_END,
            }),
        )
        assert.deepEqual(
            await reader.readPage(WORDPRESS_FEED, await restCursorAt(3)),
            { items: [] },
        )
    }
})

test("checking whether a 400 is the end: a failure that may pass goes through the job's retries, a refusal refuses the cursor", async () => {
    const cursor = await restCursorAt(3)
    for (const status of [429, 503]) {
        await assert.rejects(
            new RssOlderPosts(
                recordedSources({
                    [postsPage(WORDPRESS_POSTS, 1)]: { status },
                    [postsPage(WORDPRESS_POSTS, 3)]: PAST_END,
                }),
            ).readPage(WORDPRESS_FEED, cursor),
            (error) =>
                error instanceof SourceUnavailable && error.status === status,
        )
    }
    await assert.rejects(
        new RssOlderPosts(
            recordedSources({
                [postsPage(WORDPRESS_POSTS, 1)]: { status: 403 },
                [postsPage(WORDPRESS_POSTS, 3)]: PAST_END,
            }),
        ).readPage(WORDPRESS_FEED, cursor),
        InvalidOlderPostsCursor,
    )
    // A page 1 that is no longer posts (a challenge page, nothing) refuses
    // the cursor; one cut off on a closed connection is tried again.
    for (const body of ["<html>Just a moment...</html>", ""]) {
        await assert.rejects(
            new RssOlderPosts(
                recordedSources({
                    [postsPage(WORDPRESS_POSTS, 1)]: {
                        body,
                        headers: { "content-type": "text/html" },
                    },
                    [postsPage(WORDPRESS_POSTS, 3)]: PAST_END,
                }),
            ).readPage(WORDPRESS_FEED, cursor),
            InvalidOlderPostsCursor,
            JSON.stringify(body),
        )
    }
    await assert.rejects(
        new RssOlderPosts(
            cutOff(postsPage(WORDPRESS_POSTS, 1), {
                [postsPage(WORDPRESS_POSTS, 3)]: PAST_END,
            }),
        ).readPage(WORDPRESS_FEED, cursor),
        UnreadableWordPressPosts,
    )
})

test("REST posts get the ids, titles, links and dates polling gives them from the feed", async () => {
    const polled = await new RssFeedFetcher(recordedSources()).fetch(
        WORDPRESS_FEED,
    )
    const older = await new RssOlderPosts(recordedSources()).readPage(
        WORDPRESS_FEED,
        undefined,
    )
    assert.equal(polled.items.length, 10)
    const byId = new Map(older.items.map((item) => [item.id, item]))
    for (const item of polled.items) {
        const match = byId.get(item.id)
        assert.ok(match, `${item.id} is on the REST API's first page`)
        assert.equal(match.title, item.title)
        assert.equal(match.link, item.link)
        assert.equal(
            new Date(match.pubDate).getTime(),
            new Date(item.pubDate).getTime(),
        )
    }
    // So the ten polling stored are the first ten older Posts, not new ones.
    assert.deepEqual(
        older.items.slice(0, 10).map((item) => item.id),
        polled.items.map((item) => item.id),
    )
})

test("a guid WordPress escapes (&#038;) gets the id polling gives it from the feed", async () => {
    // Feed page 13 lists posts 121–130, which REST page 2 lists as 21–30.
    const sources = recordedSources({
        [WORDPRESS_FEED]: { body: recordedText("wordpress-feed-paged-13.xml") },
    })
    const polled = await new RssFeedFetcher(sources).fetch(WORDPRESS_FEED)
    const escaped = polled.items.filter((item) => item.id.includes("&"))
    assert.ok(escaped.length > 0, "the recorded page has an escaped guid")
    const reader = new RssOlderPosts(recordedSources())
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const second = await reader.readPage(WORDPRESS_FEED, first.next)
    const older = new Set(second.items.map((item) => item.id))
    for (const item of polled.items)
        assert.ok(older.has(item.id), `${item.id} is on REST page 2`)
})

test("a feed item without a guid keeps the id polling gave it (its link) when the REST API lists it", async () => {
    const xml = recordedText("wordpress-feed.xml")
    const firstGuid = xml.match(/<guid[^>]*>[^<]*<\/guid>/)![0]
    const sources = recordedSources({
        [WORDPRESS_FEED]: { body: xml.replace(firstGuid, "") },
    })
    const polled = await new RssFeedFetcher(sources).fetch(WORDPRESS_FEED)
    assert.equal(polled.items[0]?.id, polled.items[0]?.link)
    const first = await new RssOlderPosts(sources).readPage(
        WORDPRESS_FEED,
        undefined,
    )
    assert.deepEqual(
        first.items.slice(0, 10).map((item) => item.id),
        polled.items.map((item) => item.id),
    )
})

test("a REST answer cut off on a closed connection is retried; one that is not JSON is not WordPress", async () => {
    const cut = recordedText("wordpress-posts-page-2.json").slice(0, 500)
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 2)]: {
                body: cut,
                headers: { "content-type": "application/json" },
            },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    await assert.rejects(
        reader.readPage(WORDPRESS_FEED, first.next),
        UnreadableWordPressPosts,
    )
})

test("an API on an internationalised domain is matched to its home by host, not by text", () => {
    assert.ok(
        isUnderHome("https://xn--bcher-kva.example/wp-json/wp/v2/posts", [
            { link: "https://bücher.example/2024/01/post/" },
            { link: "https://www.bücher.example/2024/02/other/" },
        ]),
    )
    assert.ok(
        !isUnderHome("https://example.com/blog/wp-json/wp/v2/posts", [
            { link: "https://example.com/blogroll/" },
        ]),
    )
})

test("parsing a feed stays fast whatever its text holds", async () => {
    const odd = `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title><description><![CDATA[>${"<?".repeat(200_000)}]]></description></channel></rss>`
    const started = performance.now()
    await parseRssFeed(odd, "https://example.com/feed/")
    assert.ok(performance.now() - started < 2_000)
})

test("a feed without guids ids its older Posts by link on every REST page", async () => {
    const sources = recordedSources({
        [WORDPRESS_FEED]: {
            body: recordedText("wordpress-feed.xml").replace(
                /<guid[^>]*>[^<]*<\/guid>/g,
                "",
            ),
        },
    })
    const reader = new RssOlderPosts(sources)
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const second = await reader.readPage(WORDPRESS_FEED, first.next)
    assert.deepEqual(
        second.items.map((item) => item.id),
        restPageTwo.map((post) => post.link),
    )
})

test("a guidless feed item pushed onto a later REST page keeps its polled id, whatever its link's tracking keys", async () => {
    const xml = recordedText("wordpress-feed.xml")
    const guid = xml.match(/<guid[^>]*>[^<]*<\/guid>/)![0]
    const link = restPageOne[0]!.link
    const tracked = xml
        .replace(guid, "")
        .replace(`<link>${link}</link>`, `<link>${link}?utm_source=rss</link>`)
    const sources = recordedSources({
        [WORDPRESS_FEED]: { body: tracked },
        // Posts published since page 1 push the first one onto page 2.
        [postsPage(WORDPRESS_POSTS, 2)]: {
            body: JSON.stringify([restPageOne[0], ...restPageTwo]),
            headers: { "content-type": "application/json" },
        },
    })
    const polled = await new RssFeedFetcher(sources).fetch(WORDPRESS_FEED)
    const reader = new RssOlderPosts(sources)
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const second = await reader.readPage(WORDPRESS_FEED, first.next)
    assert.equal(second.items[0]?.id, polled.items[0]?.id)
    assert.equal(first.items[0]?.id, polled.items[0]?.id)
})

test("a REST answer is judged by its body: JSON sent as text/html is read, JSON with notices after it is not WordPress", async () => {
    const asHtml = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: recordedText("wordpress-posts-page-1.json"),
                headers: {
                    "content-type": "text/html; charset=UTF-8",
                    "x-wp-totalpages": "12",
                },
            },
        }),
    )
    assert.equal(
        (await asHtml.readPage(WORDPRESS_FEED, undefined)).items.length,
        100,
    )
    const noticed = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: `${recordedText("wordpress-posts-page-1.json")}<br /><b>Notice</b>: x`,
                headers: { "content-type": "application/json" },
            },
            [postsPage(
                "https://wordpress.org/news/?rest_route=/wp/v2/posts",
                1,
            )]: { status: 404 },
        }),
    )
    const first = await noticed.readPage(WORDPRESS_FEED, undefined)
    assert.equal(JSON.parse(first.next!).via, "wp-paged")
})

test("a feed without guids keeps its polled ids whatever tracking keys its links carry", async () => {
    const link = restPageOne[0]!.link
    const sources = recordedSources({
        [WORDPRESS_FEED]: {
            body: recordedText("wordpress-feed.xml")
                .replace(/<guid[^>]*>[^<]*<\/guid>/g, "")
                .replace(
                    `<link>${link}</link>`,
                    `<link>${link}?utm_source=rss</link>`,
                ),
        },
    })
    const polled = await new RssFeedFetcher(sources).fetch(WORDPRESS_FEED)
    const first = await new RssOlderPosts(sources).readPage(
        WORDPRESS_FEED,
        undefined,
    )
    assert.equal(first.items[0]?.id, polled.items[0]?.id)
})

test("a REST cursor carries at most 500 polled ids however long the feed", async () => {
    const xml = recordedText("wordpress-feed.xml")
    const start = xml.indexOf("<item>")
    const end = xml.lastIndexOf("</item>") + "</item>".length
    const item = xml
        .slice(start, xml.indexOf("</item>") + "</item>".length)
        .replace(/<guid[^>]*>[^<]*<\/guid>/g, "")
    const link = item.match(/<link>([^<]*)<\/link>/)![1]!
    const items = Array.from({ length: 800 }, (_, index) =>
        item.replace(`<link>${link}</link>`, `<link>${link}${index}/</link>`),
    ).join("")
    const reader = new RssOlderPosts(
        recordedSources({
            [WORDPRESS_FEED]: {
                body: xml.slice(0, start) + items + xml.slice(end),
            },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const cursor = JSON.parse(first.next!)
    assert.equal(cursor.via, "wp-rest")
    assert.equal(Object.keys(cursor.ids).length, 500)
})

test("a feed guid written differently from the REST API's keeps the polled one", async () => {
    const xml = recordedText("wordpress-feed.xml")
    const guid = xml.match(/<guid[^>]*>([^<]*)<\/guid>/)!
    const sources = recordedSources({
        [WORDPRESS_FEED]: {
            body: xml.replace(
                guid[0],
                `<guid isPermaLink="false">${guid[1]!.replace("https:", "http:")}</guid>`,
            ),
        },
    })
    const polled = await new RssFeedFetcher(sources).fetch(WORDPRESS_FEED)
    const first = await new RssOlderPosts(sources).readPage(
        WORDPRESS_FEED,
        undefined,
    )
    assert.ok(polled.items[0]?.id.startsWith("http:"))
    assert.equal(first.items[0]?.id, polled.items[0]?.id)
})

test("an empty REST answer is not WordPress, not a cut-off one", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: "  ",
                headers: { "content-type": "application/json" },
            },
            [postsPage(
                "https://wordpress.org/news/?rest_route=/wp/v2/posts",
                1,
            )]: { status: 404 },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(JSON.parse(first.next!).via, "wp-paged")
})

test("an empty REST answer for a stored cursor fails it like a page that is not JSON", async () => {
    for (const status of [200, 204]) {
        const reader = new RssOlderPosts(
            recordedSources({
                [postsPage(WORDPRESS_POSTS, 2)]: {
                    status,
                    headers: { "content-type": "application/json" },
                },
            }),
        )
        const first = await reader.readPage(WORDPRESS_FEED, undefined)
        await assert.rejects(
            reader.readPage(WORDPRESS_FEED, first.next),
            InvalidOlderPostsCursor,
            `status ${status}`,
        )
    }
})

test("a WordPress feed with no generator is recognised by its REST API answering", async () => {
    const reader = new RssOlderPosts(recordedSources(FEED_WITHOUT_GENERATOR))
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(first.items.length, 100)
    assert.ok(first.next)
})

test("a WordPress blog without pretty links is read through ?rest_route=", async () => {
    const restRoute = "https://wordpress.org/news/?rest_route=/wp/v2/posts"
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: { status: 404 },
            [postsPage(restRoute, 1)]: {
                body: recordedText("wordpress-posts-page-1.json"),
                headers: {
                    "content-type": "application/json",
                    "x-wp-totalpages": "12",
                },
            },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.deepEqual(
        first.items.map((item) => item.id),
        restPageOne.map(idOf),
    )
    assert.equal(JSON.parse(first.next!).endpoint, restRoute)
})

test("with the REST API closed, a WordPress blog pages through ?paged=N on its feed", async () => {
    const sources = recordedSources(REST_CLOSED)
    const reader = new RssOlderPosts(sources)

    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const polled = await new RssFeedFetcher(recordedSources()).fetch(
        WORDPRESS_FEED,
    )
    assert.deepEqual(first.items, polled.items)
    assert.ok(first.next)

    const second = await reader.readPage(WORDPRESS_FEED, first.next)
    assert.equal(second.items.length, 10)
    // The same ids the REST API gives these posts (items 11–20).
    assert.deepEqual(
        second.items.map((item) => item.id),
        restPageOne.slice(10, 20).map(idOf),
    )
    assert.ok(second.next)

    // WordPress answers a page past the last with 404: the load is complete.
    const past = await reader.readPage(
        WORDPRESS_FEED,
        second.next.replace('"page":3', '"page":1000'),
    )
    assert.deepEqual(past, { items: [] })
    assert.deepEqual(
        sources.urls.filter((url) => url.includes("paged=")),
        [`${WORDPRESS_FEED}?paged=2`, `${WORDPRESS_FEED}?paged=1000`],
    )
})

test("a blog that ignores ?paged= and serves its first page again ends there", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            ...REST_CLOSED,
            [`${WORDPRESS_FEED}?paged=2`]: {
                body: recordedText("wordpress-feed.xml"),
            },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.deepEqual(await reader.readPage(WORDPRESS_FEED, first.next), {
        items: [],
    })
})

test("a feed that is not WordPress finishes with its first page", async () => {
    const sources = recordedSources()
    const page = await new RssOlderPosts(sources).readPage(BLOG_FEED, undefined)
    const polled = await new RssFeedFetcher(recordedSources()).fetch(BLOG_FEED)
    assert.equal(page.items.length, 10)
    assert.deepEqual(page.items, polled.items)
    assert.equal(page.next, undefined)
    // Not a blog's main WordPress feed (`<home>/feed/`): no API is asked.
    assert.deepEqual(sources.urls, [BLOG_FEED])
})

test("a podcast feed that lists its whole history is complete with its first page", async () => {
    const page = await new RssOlderPosts(recordedSources()).readPage(
        PODCAST_FEED,
        undefined,
    )
    assert.equal(page.items.length, 185)
    assert.equal(page.next, undefined)
    assert.equal(page.items.at(-1)?.id, "http://relay.fm/cortex/1")
})

test("a WordPress REST API that keeps failing (a firewall's 503, a rate limit) does not stop the load: it pages by ?paged=", async () => {
    for (const status of [429, 503]) {
        const reader = new RssOlderPosts(
            recordedSources({
                [postsPage(WORDPRESS_POSTS, 1)]: { status },
                [postsPage(
                    "https://wordpress.org/news/?rest_route=/wp/v2/posts",
                    1,
                )]: { status },
            }),
        )
        const first = await reader.readPage(WORDPRESS_FEED, undefined)
        assert.equal(first.items.length, 10)
        assert.equal(
            JSON.parse(first.next!).via,
            "wp-paged",
            `status ${status}`,
        )
    }
})

test("for a feed that does not say it is WordPress, a failing API check only means there is none", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            ...FEED_WITHOUT_GENERATOR,
            [postsPage(WORDPRESS_POSTS, 1)]: { status: 503 },
        }),
    )
    const page = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(page.items.length, 10)
    assert.equal(page.next, undefined)
})

test("a podcast hosted elsewhere that links to a WordPress site keeps its own episodes", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            [PODCAST_FEED]: {
                body: recordedText("podcast-feed.xml").replace(
                    "<link>https://relay.fm/cortex</link>",
                    "<link>https://wordpress.org/news</link>",
                ),
            },
        }),
    )
    // No recorded API answer is asked for: the replay would throw.
    const page = await reader.readPage(PODCAST_FEED, undefined)
    assert.equal(page.items.length, 185)
    assert.equal(page.next, undefined)
})

test("a WordPress category feed pages through its own ?paged=, not the whole blog's API", async () => {
    const category = "https://wordpress.org/news/category/releases/feed/"
    const sources = recordedSources({
        [category]: { body: recordedText("wordpress-feed.xml") },
    })
    const first = await new RssOlderPosts(sources).readPage(category, undefined)
    assert.equal(JSON.parse(first.next!).via, "wp-paged")
    assert.deepEqual(sources.urls, [category])
})

test("a WordPress Atom feed's older Posts get the links polling ids them by", async () => {
    const atom = "https://wordpress.org/news/feed/atom/"
    const polled = await new RssFeedFetcher(recordedSources()).fetch(atom)
    assert.equal(polled.items[0]?.id, polled.items[0]?.link)
    const reader = new RssOlderPosts(recordedSources())
    const first = await reader.readPage(atom, undefined)
    assert.deepEqual(
        first.items.slice(0, 10).map((item) => item.id),
        polled.items.map((item) => item.id),
    )
    const second = await reader.readPage(atom, first.next)
    assert.deepEqual(
        second.items.map((item) => item.id),
        restPageTwo.map((post) => post.link),
    )
})

test("a feed that is gone (410) reads as a last, empty page", async () => {
    const reader = new RssOlderPosts(
        recordedSources({ [BLOG_FEED]: { status: 410 } }),
    )
    assert.deepEqual(await reader.readPage(BLOG_FEED, undefined), {
        items: [],
    })
})

test("a feed listing its items oldest first is read newest first, so the cap keeps the newest", async () => {
    const xml = recordedText("podcast-feed.xml")
    const start = xml.indexOf("<item>")
    const end = xml.lastIndexOf("</item>") + "</item>".length
    const items = xml.slice(start, end).split(/(?<=<\/item>)\s*/)
    const reversed = `${xml.slice(0, start)}${items.reverse().join("\n")}${xml.slice(end)}`
    assert.ok(
        reversed.indexOf("cortex/1</guid>") <
            reversed.indexOf("cortex/185</guid>"),
        "the feed lists its oldest episode first",
    )
    const page = await new RssOlderPosts(
        recordedSources({ [PODCAST_FEED]: { body: reversed } }),
    ).readPage(PODCAST_FEED, undefined)
    assert.equal(page.items[0]?.id, "http://relay.fm/cortex/185")
    assert.equal(page.items.at(-1)?.id, "http://relay.fm/cortex/1")
})

test("a REST API that answers with no posts (episodes in another post type) is not used", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: "[]",
                headers: { "content-type": "application/json" },
            },
            [postsPage(
                "https://wordpress.org/news/?rest_route=/wp/v2/posts",
                1,
            )]: { status: 404 },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(first.items.length, 10)
    assert.equal(JSON.parse(first.next!).via, "wp-paged")
})

test("a REST API that refuses the stored cursor, or answers with a page, fails it, so a later retry starts again from the feed", async () => {
    const refusals = [
        { status: 401, body: '{"code":"rest_cannot_access"}' },
        { status: 403, body: "<html>challenge</html>" },
        { status: 404 },
        { status: 410 },
        {
            body: "<html>home page</html>",
            headers: { "content-type": "text/html" },
        },
    ]
    for (const reply of refusals) {
        const reader = new RssOlderPosts(
            recordedSources({ [postsPage(WORDPRESS_POSTS, 2)]: reply }),
        )
        const first = await reader.readPage(WORDPRESS_FEED, undefined)
        await assert.rejects(
            reader.readPage(WORDPRESS_FEED, first.next),
            InvalidOlderPostsCursor,
            JSON.stringify(reply),
        )
    }
})

test("a REST page that fails for now (5xx, rate limit, cut off) goes through the job's retries", async () => {
    for (const status of [429, 503]) {
        const reader = new RssOlderPosts(
            recordedSources({ [postsPage(WORDPRESS_POSTS, 2)]: { status } }),
        )
        const first = await reader.readPage(WORDPRESS_FEED, undefined)
        await assert.rejects(
            reader.readPage(WORDPRESS_FEED, first.next),
            SourceUnavailable,
        )
    }
    const reader = new RssOlderPosts(cutOff(postsPage(WORDPRESS_POSTS, 2)))
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    await assert.rejects(
        reader.readPage(WORDPRESS_FEED, first.next),
        UnreadableWordPressPosts,
    )
})

test("a WordPress feed whose API answer is cut off pages by ?paged=", async () => {
    const reader = new RssOlderPosts(cutOff(postsPage(WORDPRESS_POSTS, 1)))
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(JSON.parse(first.next!).via, "wp-paged")
})

test("one post linking off the blog (a link post) does not turn its REST API off", async () => {
    const page = recordedJson<RecordedPost[]>("wordpress-posts-page-1.json")
    page[3] = { ...page[3]!, link: "https://example.com/elsewhere/" }
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: JSON.stringify(page),
                headers: {
                    "content-type": "application/json",
                    "x-wp-totalpages": "12",
                },
            },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(JSON.parse(first.next!).via, "wp-rest")
    assert.equal(first.items.length, 100)
})

test("REST titles are text, as the feed gives them: markup is dropped, entities read", async () => {
    const page = recordedJson<RecordedPost[]>("wordpress-posts-page-1.json")
    page[50] = {
        ...page[50]!,
        title: { rendered: "Why <em>this</em> matters &#8211; &lt;b&gt;" },
    }
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: JSON.stringify(page),
                headers: { "content-type": "application/json" },
            },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(first.items[50]?.title, "Why this matters \u2013 <b>")
})

test("a REST post without date_gmt is left undated, not dated in the site's own zone", async () => {
    const page = recordedJson<RecordedPost[]>("wordpress-posts-page-1.json")
    page[50] = { ...page[50]!, date_gmt: null as unknown as string }
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: JSON.stringify(page),
                headers: { "content-type": "application/json" },
            },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(first.items[50]?.pubDate, "")
})

test("a WordPress feed whose API answers with PHP notices before the JSON pages by ?paged=", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: `<br /><b>Deprecated</b>: notice<br />${recordedText("wordpress-posts-page-1.json")}`,
                headers: { "content-type": "application/json" },
            },
            [postsPage(
                "https://wordpress.org/news/?rest_route=/wp/v2/posts",
                1,
            )]: { status: 404 },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(JSON.parse(first.next!).via, "wp-paged")
})

test("a REST API that lists another blog's posts (a post's comments feed) is not used", async () => {
    const post = "https://wordpress.org/news/2026/12/vince"
    const comments = `${post}/feed/`
    const sources = recordedSources({
        [comments]: {
            body: recordedText("wordpress-feed.xml").replaceAll(
                "<link>https://wordpress.org/news</link>",
                `<link>${post}</link>`,
            ),
        },
        [postsPage(`${post}/wp-json/wp/v2/posts`, 1)]: {
            body: recordedText("wordpress-posts-page-1.json"),
            headers: { "content-type": "application/json" },
        },
        [postsPage(`${post}/?rest_route=/wp/v2/posts`, 1)]: {
            body: recordedText("wordpress-posts-page-1.json"),
            headers: { "content-type": "application/json" },
        },
    })
    const first = await new RssOlderPosts(sources).readPage(comments, undefined)
    assert.equal(first.items.length, 10)
    assert.equal(JSON.parse(first.next!).via, "wp-paged")
})

test("a feed that is gone (404) reads as a last, empty page", async () => {
    const reader = new RssOlderPosts(
        recordedSources({ [BLOG_FEED]: { status: 404 } }),
    )
    assert.deepEqual(await reader.readPage(BLOG_FEED, undefined), {
        items: [],
    })
})

test("a blog that serves the previous ?paged= page again ends there", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            ...REST_CLOSED,
            [`${WORDPRESS_FEED}?paged=3`]: {
                body: recordedText("wordpress-feed-paged-2.xml"),
            },
        }),
    )
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const second = await reader.readPage(WORDPRESS_FEED, first.next)
    assert.equal(second.items.length, 10)
    assert.deepEqual(await reader.readPage(WORDPRESS_FEED, second.next), {
        items: [],
    })
})

test("the REST API is asked only for a blog's main post feed", () => {
    const home = "https://blog.example.com/"
    const api = ["https://blog.example.com/wp-json/wp/v2/posts"]
    for (const feed of [
        "https://blog.example.com/feed/",
        "https://blog.example.com/feed/atom/",
        "https://blog.example.com/feed/rss2/",
        "https://blog.example.com/index.php/feed/",
        "https://www.blog.example.com/?feed=rss2",
        "https://blog.example.com/feed/?utm_source=reader",
    ])
        assert.deepEqual(wordpressPostsEndpoints(home, feed, false), api, feed)
    for (const feed of [
        "https://blog.example.com/category/news/feed/",
        "https://blog.example.com/comments/feed/",
        "https://blog.example.com/2024/05/post/feed/",
        "https://blog.example.com/?feed=rss2&cat=3",
        "https://blog.example.com/?m=202301&feed=rss2",
        "https://blog.example.com/feed/rdf/",
        "https://blog.example.com/rss",
        "https://other.example.com/feed/",
        "https://blog.example.com/feed.xml",
    ])
        assert.deepEqual(wordpressPostsEndpoints(home, feed, false), [], feed)
    // Without the home the feed links to, no API is asked.
    assert.deepEqual(
        wordpressPostsEndpoints(
            undefined,
            "https://blog.example.com/feed/",
            true,
        ),
        [],
    )
    assert.deepEqual(
        wordpressPostsEndpoints(
            "https://example.com/blog",
            "https://example.com/blog/feed/",
            true,
        ),
        [
            "https://example.com/blog/wp-json/wp/v2/posts",
            "https://example.com/blog/?rest_route=/wp/v2/posts",
        ],
    )
})

test("an Atom feed ids its Posts by link as polling does, whatever comes before its root", async () => {
    const empty = await parseRssFeed(
        '<?xml version="1.0"?><!-- from <rss> --><feed xmlns="http://www.w3.org/2005/Atom"><title>A</title></feed>',
        "https://example.com/feed/atom/",
    )
    assert.equal(empty.idsAreLinks, true)
    const withSubset = await parseRssFeed(
        '<?xml version="1.0"?><!-- a --><!DOCTYPE feed [<!ENTITY a "b">]><feed xmlns="http://www.w3.org/2005/Atom"><title>A</title></feed>',
        "https://example.com/feed/atom/",
    )
    assert.equal(withSubset.idsAreLinks, true)
    const quoted = await parseRssFeed(
        '<?xml version="1.0"?><!DOCTYPE feed [<!ENTITY x "]>"><!-- ] > -->]><feed xmlns="http://www.w3.org/2005/Atom"><title>A</title></feed>',
        "https://example.com/feed/atom/",
    )
    assert.equal(quoted.idsAreLinks, true)
    const started = performance.now()
    await parseRssFeed(
        `<?xml version="1.0"?>${"<!-- c -->".repeat(40)}<!DOCTYPE feed [<!ENTITY a "b">]><rss version="2.0"><channel><title>A</title></channel></rss>`,
        "https://example.com/feed/",
    )
    assert.ok(performance.now() - started < 1_000)
    const commented = await parseRssFeed(
        `<?xml version="1.0"?><!-- mirrored from <feed> -->${recordedText("wordpress-feed.xml").replace(/^<\?xml[^>]*\?>/, "")}`,
        WORDPRESS_FEED,
    )
    assert.equal(commented.idsAreLinks, false)
})

test("a ?paged= page holding only Posts newer than those read (many published since) is skipped, not the end", async () => {
    const sources = recordedSources(REST_CLOSED)
    const reader = new RssOlderPosts(sources)
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const cursor = JSON.parse(first.next!)
    const skipped = await reader.readPage(
        WORDPRESS_FEED,
        JSON.stringify({ ...cursor, before: "2001-01-01T00:00:00.000Z" }),
    )
    assert.deepEqual(skipped.items, [])
    const next = JSON.parse(skipped.next!)
    assert.equal(next.page, 3)
    assert.equal(next.before, "2001-01-01T00:00:00.000Z")
})

test("a ?paged= page keeps Posts published at the same time as the oldest read", async () => {
    const reader = new RssOlderPosts(recordedSources(REST_CLOSED))
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const newestOnPageTwo = new Date(
        `${restPageOne[10]!.date_gmt}Z`,
    ).toISOString()
    const page = await reader.readPage(
        WORDPRESS_FEED,
        JSON.stringify({ ...JSON.parse(first.next!), before: newestOnPageTwo }),
    )
    assert.equal(page.items.length, 10)
})

test("a ?paged= page keeps its undated Posts, as the first page does", async () => {
    const sources = recordedSources({
        ...REST_CLOSED,
        [`${WORDPRESS_FEED}?paged=2`]: {
            body: recordedText("wordpress-feed-paged-2.xml").replace(
                /<pubDate>[^<]*<\/pubDate>/,
                "",
            ),
        },
    })
    const reader = new RssOlderPosts(sources)
    const first = await reader.readPage(WORDPRESS_FEED, undefined)
    const second = await reader.readPage(WORDPRESS_FEED, first.next)
    assert.equal(second.items.length, 10)
})

test("an API answer that is not a list of posts is not WordPress", async () => {
    const reader = new RssOlderPosts(
        recordedSources({
            ...FEED_WITHOUT_GENERATOR,
            [postsPage(WORDPRESS_POSTS, 1)]: {
                body: "<!doctype html><title>Home</title>",
                headers: { "content-type": "text/html" },
            },
        }),
    )
    const page = await reader.readPage(WORDPRESS_FEED, undefined)
    assert.equal(page.items.length, 10)
    assert.equal(page.next, undefined)
})

test("a feed that fails is thrown, so the page job retries it", async () => {
    const reader = new RssOlderPosts(
        recordedSources({ [BLOG_FEED]: { status: 502 } }),
    )
    await assert.rejects(
        reader.readPage(BLOG_FEED, undefined),
        SourceUnavailable,
    )
})

test("a cursor that cannot be read is refused, not retried as a provider failure", async () => {
    const reader = new RssOlderPosts(recordedSources())
    for (const cursor of [
        "50",
        "{}",
        '{"via":"wp-rest","endpoint":"file:///etc/passwd","page":2}',
        '{"via":"wp-paged","page":0,"before":"2026-01-01T00:00:00.000Z","first":"a","last":"b"}',
        '{"via":"substack","page":2}',
    ])
        await assert.rejects(
            reader.readPage(WORDPRESS_FEED, cursor),
            InvalidOlderPostsCursor,
        )
})

test("an aborted page job is rethrown as it is", async () => {
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
        new RssOlderPosts(recordedSources()).readPage(
            WORDPRESS_FEED,
            undefined,
            { signal: controller.signal },
        ),
        (error) => error instanceof Error && error.name === "AbortError",
    )
})

/** A first Subscription's load of a recorded feed, through the older-Posts machinery. */
function load(rssLink: string, sources: typeof fetch, cap = 1_000) {
    const startedAt = new Date("2026-12-31T12:00:00Z")
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: startedAt })],
        sourceHistories: [SourceHistory.start(rssLink, startedAt)],
    })
    const queued: OlderPostsPageJob[] = [
        { rssLink, load: startedAt.getTime(), page: 0 },
    ]
    const quiet = { debug() {}, info() {}, warn() {}, error() {} }
    const deps: OlderPostsDeps = {
        histories: store.sourceHistories,
        posts: store.posts,
        readers: olderPostsReaders({ fetchSource: sources, log: quiet }),
        queue: {
            async enqueuePage(page) {
                queued.push(page)
            },
            async hurryPage() {},
            async pageFailed() {
                return false
            },
        },
        transaction: store.transaction,
        cap,
        log: quiet,
        now: () => startedAt,
    }
    const run = async () => {
        let pages = 0
        while (queued.length > 0) {
            await loadOlderPostsPage(queued.shift()!, deps)
            pages++
        }
        return pages
    }
    return { store, run }
}

test("a feed listing more items than the cap stores items up to the cap and finishes without paging", async () => {
    const { store, run } = load(PODCAST_FEED, recordedSources(), 50)
    assert.equal(await run(), 1)
    const history = await store.sourceHistories.find(PODCAST_FEED)
    assert.equal(history?.state, "capped")
    assert.equal(history?.loaded, 50)
    const stored = await store.posts.listByLink(PODCAST_FEED)
    assert.equal(stored.length, 50)
    // The newest 50, as the feed lists them.
    assert.ok(stored.some((post) => post.id === "http://relay.fm/cortex/185"))
    assert.ok(!stored.some((post) => post.id === "http://relay.fm/cortex/1"))
})

test("a full podcast feed under the cap is complete with every episode", async () => {
    const { store, run } = load(PODCAST_FEED, recordedSources())
    assert.equal(await run(), 1)
    const history = await store.sourceHistories.find(PODCAST_FEED)
    assert.equal(history?.state, "complete")
    assert.equal((await store.posts.listByLink(PODCAST_FEED)).length, 185)
})

test("an RSS Source that is not WordPress finishes at once as complete", async () => {
    const { store, run } = load(BLOG_FEED, recordedSources())
    assert.equal(await run(), 1)
    const history = await store.sourceHistories.find(BLOG_FEED)
    assert.equal(history?.state, "complete")
    assert.equal(history?.loaded, 10)
})

test("a WordPress blog loads its older Posts page by page, and what polling stored is not stored twice", async () => {
    const sources = recordedSources({
        [postsPage(WORDPRESS_POSTS, 2)]: {
            body: recordedText("wordpress-posts-page-2.json"),
            headers: {
                "content-type": "application/json",
                "x-wp-totalpages": "2",
            },
        },
    })
    const { store, run } = load(WORDPRESS_FEED, sources)
    const polled = await new RssFeedFetcher(recordedSources()).fetch(
        WORDPRESS_FEED,
    )
    await store.posts.saveAll(
        polled.items.map((item) => fetchedPost(WORDPRESS_FEED, item)),
    )

    assert.equal(await run(), 2)
    const history = await store.sourceHistories.find(WORDPRESS_FEED)
    assert.equal(history?.state, "complete")
    const stored = await store.posts.listByLink(WORDPRESS_FEED)
    assert.equal(stored.length, restPageOne.length + restPageTwo.length)
    assert.equal(new Set(stored.map((post) => post.id)).size, stored.length)
})

test("every RSS Source other than a YouTube channel or Spotify show is read through its feed", () => {
    const readers = olderPostsReaders({ log: { warn() {} } })
    assert.ok(readers.readerFor(WORDPRESS_FEED) instanceof RssOlderPosts)
    assert.ok(readers.readerFor(PODCAST_FEED) instanceof RssOlderPosts)
})

/** The recordings, with `url` answering JSON whose connection drops mid-body. */
function cutOff(
    url: string,
    overrides: Parameters<typeof recordedSources>[0] = {},
): typeof fetch {
    const sources = recordedSources({
        ...overrides,
        [url]: {
            body: "placeholder",
            headers: { "content-type": "application/json" },
        },
    })
    return async (input, init) => {
        const response = await sources(input, init)
        const asked = new URL(input instanceof Request ? input.url : input)
        asked.searchParams.delete("_fields")
        if (asked.toString() !== url) return response
        const body = new ReadableStream({
            start(controller) {
                controller.enqueue(new TextEncoder().encode('[{"guid":'))
                controller.error(new TypeError("terminated"))
            },
        })
        return new Response(body, { headers: response.headers })
    }
}
