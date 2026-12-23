/** Findings of the #96 review, each kept from coming back. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { PrivateProfile } from "../../domain/sources/source.js"
import { refreshSource } from "../../application/sources/refreshSource.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import {
    ACCOUNT_LINK,
    blueskySources,
    DID,
    FIRST,
    recorded,
    type Reply,
} from "../../test/support/blueskyReplay.js"
import { olderPostsReaders } from "../history/olderPostsReaders.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { RssOlderPosts } from "../rss/rssOlderPosts.js"

const plain = FIRST.feed.find((item) => !item.post.embed)!.post

async function read(post: object) {
    const reader = new RssFeedFetcher(
        blueskySources({
            feed: {
                body: {
                    feed: [
                        {
                            post: {
                                ...plain,
                                record: {
                                    text: "hello",
                                    createdAt: "2026-12-01T10:00:00Z",
                                },
                                ...post,
                            },
                        },
                    ],
                },
            },
        }),
    )
    return (await reader.fetch(ACCOUNT_LINK)).items[0]!
}

function readersOver(extra: Record<string, Reply>) {
    return olderPostsReaders({
        fetchSource: blueskySources(extra),
        log: { warn() {} },
    })
}

test("a Bluesky feed followed as RSS before is still read as RSS", async () => {
    const rss = `${ACCOUNT_LINK}/rss`
    assert.ok(readersOver({}).readerFor(rss) instanceof RssOlderPosts)
    const asked: string[] = []
    const reader = new RssFeedFetcher(async (input) => {
        asked.push(String(input))
        return new Response(
            '<rss version="2.0"><channel><title>Bluesky</title></channel></rss>',
        )
    })
    assert.equal((await reader.fetch(rss)).title, "Bluesky")
    assert.equal(asked[0], rss)
})

test("the summary is plain text that never repeats the title", async () => {
    assert.equal((await read({})).summary, "")
    const long = await read({
        record: { text: "One\n\n<two>", createdAt: "2026-12-01T10:00:00Z" },
    })
    assert.equal(long.summary, "<two>")
})

test("older Posts stop when the account hides from signed-out people", async () => {
    const reader = readersOver({
        feed: {
            body: {
                ...FIRST,
                feed: FIRST.feed.map((item) => ({
                    post: {
                        ...item.post,
                        author: {
                            ...item.post.author,
                            labels: [{ val: "!no-unauthenticated" }],
                        },
                    },
                })),
            },
        },
    }).readerFor(ACCOUNT_LINK)!
    await assert.rejects(
        reader.readPage(ACCOUNT_LINK, undefined),
        PrivateProfile,
    )
})

test("a Post's own picture is its image, for emails and the preview", async () => {
    const image = "https://cdn.bsky.app/a.jpg"
    assert.equal(
        (await read({ embed: { images: [{ fullsize: image }] } })).imageUrl,
        image,
    )
    assert.equal(
        (await read({ embed: { thumbnail: image, playlist: "x" } })).imageUrl,
        image,
    )
    assert.equal(
        (
            await read({
                embed: {
                    external: { uri: "https://a.example/", thumb: image },
                },
            })
        ).imageUrl,
        image,
    )
    assert.equal((await read({})).imageUrl, undefined)
})

test("a video without a picture is still a video", async () => {
    const post = await read({
        record: { text: "", createdAt: "2026-12-01T10:00:00Z" },
        embed: {
            $type: "app.bsky.embed.video#view",
            playlist: "https://video.bsky.app/a.m3u8",
        },
    })
    assert.equal(post.title, "Video")
    assert.match(
        post.content,
        /<a href="https:\/\/bsky\.app\/profile\/did:plc:/,
    )
})

test("an account that disappears halfway fails the load, so it is retried", async () => {
    const reader = readersOver({
        [`feed:${FIRST.cursor}`]: {
            status: 400,
            body: recorded("profile-missing.json"),
        },
    }).readerFor(ACCOUNT_LINK)!
    await assert.rejects(
        reader.readPage(ACCOUNT_LINK, FIRST.cursor),
        SourceUnavailable,
    )
})

test("a picture Bluesky marks as sensitive is a link, not a picture", async () => {
    const post = await read({
        uri: `at://${DID}/app.bsky.feed.post/3s`,
        labels: [{ val: "graphic-media" }],
        embed: {
            images: [{ fullsize: "https://cdn.bsky.app/a.jpg", alt: "A" }],
        },
    })
    assert.equal(post.imageUrl, undefined)
    assert.doesNotMatch(post.content, /<img/)
    assert.match(post.content, /<a href="[^"]+">A<\/a>/)
})

test("a picture marked as sensitive after it was stored goes away", async () => {
    const store = memoryRepositories()
    const poll = async (labels: object[], now: string) => {
        const post = {
            ...plain,
            labels,
            embed: { images: [{ fullsize: "https://cdn.bsky.app/a.jpg" }] },
        }
        await refreshSource(
            ACCOUNT_LINK,
            {
                ...store,
                feeds: new RssFeedFetcher(
                    blueskySources({ feed: { body: { feed: [{ post }] } } }),
                ),
            },
            "manual",
            new Date(now),
        )
        return (await store.posts.listByLink(ACCOUNT_LINK))[0]?.imageUrl
    }
    assert.ok(await poll([], "2027-01-01T10:00:00Z"))
    assert.equal(
        await poll([{ val: "porn" }], "2027-01-01T11:00:00Z"),
        undefined,
    )
})
