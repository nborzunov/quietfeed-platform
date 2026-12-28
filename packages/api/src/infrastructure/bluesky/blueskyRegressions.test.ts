/** Findings of the #96 review, each kept from coming back. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { messages as m } from "../i18n/en.js"
import { PrivateProfile } from "../../domain/sources/source.js"
import { refreshSource } from "../../application/sources/refreshSource.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { Source } from "../../domain/sources/source.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { testStorage } from "../../test/support/testStorage.js"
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
import { createSourceFetch } from "../rss/sourceTransport.js"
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
    assert.equal(post.title, m.socialPost.video)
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
    const store = await testStorage()
    const poll = async (labels: object[], now: string) => {
        const post = {
            ...plain,
            labels,
            embed: { images: [{ fullsize: "https://cdn.bsky.app/a.jpg" }] },
        }
        await refreshSource(
            ACCOUNT_LINK,
            {
                ...featuresOff,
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

const PHOTO = {
    images: [{ fullsize: "https://cdn.bsky.app/a.jpg", alt: "A" }],
}

test("a picture's ratio is not its size in pixels", async () => {
    const image = async (width: number, height: number) =>
        (
            await read({
                embed: {
                    images: [
                        {
                            fullsize: "https://cdn.bsky.app/a.jpg",
                            aspectRatio: { width, height },
                        },
                    ],
                },
            })
        ).content
    assert.match(await image(16, 9), /width="1000" height="563"/)
    assert.match(await image(1200, 800), /width="1200" height="800"/)
})

test("pictures of an account labelled adult as a whole are links", async () => {
    const by = (uri: string) => ({
        author: { ...plain.author, labels: [{ val: "porn", uri }] },
        embed: PHOTO,
    })
    const post = await read(by(DID))
    assert.equal(post.imageUrl, undefined)
    assert.doesNotMatch(post.content, /<img/)
    // A label on the profile is about its avatar, not the posts.
    const profile = `at://${DID}/app.bsky.actor.profile/self`
    assert.ok((await read(by(profile))).imageUrl)
})

test("what Bluesky's moderators hide or cover is not shown", async () => {
    assert.equal(await read({ labels: [{ val: "!hide" }] }), undefined)
    for (const covered of [
        await read({ labels: [{ val: "!warn" }], embed: PHOTO }),
        await read({
            author: { ...plain.author, labels: [{ val: "!warn", uri: DID }] },
            embed: PHOTO,
        }),
    ]) {
        assert.equal(covered.title, m.socialPost.behindWarningOnBluesky)
        assert.doesNotMatch(JSON.stringify(covered), /hello|cdn\.bsky/)
        assert.match(covered.content, /<a href="https:\/\/bsky\.app/)
        assert.equal(covered.imageWithheld, true)
    }
    const gore = await read({ labels: [{ val: "gore" }], embed: PHOTO })
    assert.equal(gore.imageUrl, undefined)
    for (const val of ["!hide", "!warn"]) {
        const quoting = await read({
            embed: {
                record: {
                    uri: "at://did:plc:quoted/app.bsky.feed.post/3q",
                    author: { did: "did:plc:quoted", handle: "q.example" },
                    value: { text: "the quoted words" },
                    labels: [{ val }],
                },
            },
        })
        assert.doesNotMatch(quoting.content, /the quoted words/)
        assert.match(quoting.content, /did:plc:quoted\/post\/3q/)
    }
})

test("an avatar Bluesky covers is not the Source's picture", async () => {
    for (const val of ["porn", "gore", "!warn"]) {
        const profile = {
            ...recorded<object>("profile.json"),
            labels: [{ val }],
        }
        const feed = await new RssFeedFetcher(
            blueskySources({ profile: { body: profile } }),
        ).fetch(ACCOUNT_LINK)
        assert.equal(feed.imageUrl, undefined)
    }
})

test("an account Bluesky hides as a whole is unavailable, not empty", async () => {
    const labels = [{ val: "!hide", uri: DID }]
    const extra: Record<string, Reply> = {
        profile: { body: { ...recorded<object>("profile.json"), labels } },
        feed: {
            body: {
                feed: [
                    { post: { ...plain, author: { ...plain.author, labels } } },
                ],
            },
        },
    }
    await assert.rejects(
        new RssFeedFetcher(blueskySources(extra)).fetch(ACCOUNT_LINK),
        SourceUnavailable,
    )
    await assert.rejects(
        readersOver(extra)
            .readerFor(ACCOUNT_LINK)!
            .readPage(ACCOUNT_LINK, undefined),
        SourceUnavailable,
    )
})

test("a thread reply whose start is on another page still arrives", async () => {
    const own = `at://${DID}/app.bsky.feed.post`
    const reply = {
        post: {
            ...plain,
            uri: `${own}/3reply`,
            record: {
                ...plain.record,
                reply: {
                    root: { uri: `${own}/3root` },
                    parent: { uri: `${own}/3root` },
                },
            },
        },
    }
    const sources = blueskySources()
    // Bluesky leaves such a reply out unless every reply is asked for.
    const fetchSource: typeof fetch = async (input, init) => {
        const url = new URL(String(input))
        const all = url.searchParams.get("filter") === "posts_with_replies"
        return all
            ? Response.json({ feed: [{ post: plain }, reply] })
            : url.pathname.endsWith("getAuthorFeed")
              ? Response.json({ feed: [{ post: plain }] })
              : sources(input, init)
    }
    const ids = [plain.uri, `${own}/3reply`]
    const polled = await new RssFeedFetcher(fetchSource).fetch(ACCOUNT_LINK)
    assert.deepEqual(
        polled.items.map((item) => item.id),
        ids,
    )
    const older = await olderPostsReaders({
        fetchSource,
        log: { warn() {} },
    })
        .readerFor(ACCOUNT_LINK)!
        .readPage(ACCOUNT_LINK, undefined)
    assert.deepEqual(
        older.items.map((item) => item.id),
        ids,
    )
})

test("a post Bluesky hides after it was stored loses its words and picture", async () => {
    const store = await testStorage()
    const poll = async (labels: object[], now: string) => {
        const post = { ...plain, labels, embed: PHOTO }
        const feeds = new RssFeedFetcher(
            blueskySources({ feed: { body: { feed: [{ post }] } } }),
        )
        await refreshSource(
            ACCOUNT_LINK,
            { ...featuresOff, ...store, feeds },
            "manual",
            new Date(now),
        )
        return store.posts.listByLink(ACCOUNT_LINK)
    }
    const hide = [{ val: "!hide" }]
    // Never stored: it does not arrive at all.
    assert.equal((await poll(hide, "2026-12-23T10:00:00Z")).length, 0)
    const [shown] = await poll([], "2026-12-23T11:00:00Z")
    assert.ok(shown?.imageUrl)
    const [hidden] = await poll(hide, "2026-12-23T12:00:00Z")
    assert.equal(hidden?.title, m.socialPost.hiddenByBluesky)
    assert.equal(hidden?.imageUrl, undefined)
    assert.doesNotMatch(hidden?.content ?? "", /cdn\.bsky|<img/)
    assert.ok(!hidden?.content.includes(plain.record!.text!))
})

test("a picture that is small keeps its own size", async () => {
    const post = await read({
        embed: {
            images: [
                {
                    fullsize: "https://cdn.bsky.app/a.jpg",
                    aspectRatio: { width: 64, height: 64 },
                },
            ],
        },
    })
    assert.match(post.content, /width="64" height="64"/)
})

test("a poll works when only the list of replies fails", async () => {
    const sources = blueskySources()
    const fetchSource: typeof fetch = async (input, init) => {
        if (String(input).includes("posts_with_replies"))
            throw new SourceUnavailable("busy", undefined, false, 503)
        return sources(input, init)
    }
    const feed = await new RssFeedFetcher(fetchSource).fetch(ACCOUNT_LINK)
    assert.ok(feed.items.length > 0)
})

test("a ratio that is not fully reduced is still a ratio", async () => {
    for (const [width, height, shown] of [
        [16, 10, 625],
        [21, 9, 429],
    ] as const) {
        const post = await read({
            embed: {
                images: [
                    {
                        fullsize: "https://cdn.bsky.app/a.jpg",
                        aspectRatio: { width, height },
                    },
                ],
            },
        })
        assert.match(post.content, new RegExp(`width="1000" height="${shown}"`))
    }
})

test("a rate limit on the list of replies keeps the Posts and is waited out", async () => {
    const sources = blueskySources()
    const now = new Date("2026-12-23T12:00:00Z")
    const retryAt = +now + 3 * 3_600_000
    const fetchSource: typeof fetch = async (input, init) => {
        if (String(input).includes("posts_with_replies"))
            throw new SourceUnavailable("busy", retryAt, false, 429)
        return sources(input, init)
    }
    const store = await testStorage({
        sources: [
            new Source({ rssLink: ACCOUNT_LINK, lastFetchAt: new Date(0) }),
        ],
    })
    const feeds = new RssFeedFetcher(fetchSource)
    const posts = await refreshSource(
        ACCOUNT_LINK,
        { ...featuresOff, ...store, feeds },
        "automatic",
        now,
    )
    assert.ok(posts.length > 0)
    const refresh = (await store.sources.findByLink(ACCOUNT_LINK))!.refresh
    assert.equal(refresh.state.error, undefined)
    for (const mode of ["automatic", "manual"] as const) {
        assert.equal(refresh.canAttempt(new Date(retryAt - 1), mode), false)
        assert.equal(refresh.canAttempt(new Date(retryAt), mode), true)
    }
})

/** Bluesky with the list of replies limited, and maybe the profile down. */
function limitedReplies(retryAt?: number, profileDown = false): typeof fetch {
    const sources = blueskySources()
    return async (input, init) => {
        if (String(input).includes("posts_with_replies"))
            throw new SourceUnavailable("busy", retryAt, false, 429)
        if (profileDown && String(input).includes("getProfile"))
            throw new SourceUnavailable("down", undefined, false, 503)
        return sources(input, init)
    }
}

test("a rate limit that names no time is still waited out", async () => {
    const before = Date.now()
    const feed = await new RssFeedFetcher(limitedReplies()).fetch(ACCOUNT_LINK)
    assert.ok(feed.items.length > 0)
    assert.ok(feed.retryAt! >= before + 3_600_000)
})

test("a poll that fails as well keeps the wait Bluesky asked for", async () => {
    const retryAt = Date.now() + 3 * 3_600_000
    await assert.rejects(
        new RssFeedFetcher(limitedReplies(retryAt, true)).fetch(ACCOUNT_LINK),
        (error) =>
            error instanceof SourceUnavailable &&
            error.status === 503 &&
            error.retryAt === retryAt,
    )
})

test("an opened post behind a warning says why it has no text", async () => {
    const post = await read({ labels: [{ val: "!warn" }] })
    assert.ok(post.content.includes(m.socialPost.behindWarningOnBluesky))
})

test("a rate limit's own reset time is the wait", async () => {
    const at = Math.floor(Date.now() / 1000)
    const retryAt = async (headers: Record<string, string>) => {
        const fetchSource = createSourceFetch({
            fetchPage: async () => new Response("", { status: 429, headers }),
            resolveHost: async () => ["93.184.216.34"],
        })
        const error = await fetchSource("https://example.com/").catch(
            (error: unknown) => error,
        )
        assert.ok(error instanceof SourceUnavailable)
        return error.retryAt === undefined
            ? undefined
            : Math.round(error.retryAt / 1000) - at
    }
    // Bluesky gives a Unix time; others give the seconds left.
    assert.equal(await retryAt({ "ratelimit-reset": String(at + 300) }), 300)
    const left = await retryAt({ "ratelimit-reset": "300" })
    assert.ok(left! >= 299 && left! <= 302)
    const asked = await retryAt({
        "retry-after": "60",
        "ratelimit-reset": String(at + 300),
    })
    assert.ok(asked! <= 62)
    assert.equal(await retryAt({}), undefined)
})

test("a rate limit without a time is waited out on every request", async () => {
    for (const limited of ["getProfile", "posts_and_author_threads"]) {
        const sources = blueskySources()
        const fetchSource: typeof fetch = async (input, init) => {
            if (String(input).includes(limited))
                throw new SourceUnavailable("busy", undefined, false, 429)
            return sources(input, init)
        }
        const before = Date.now()
        await assert.rejects(
            new RssFeedFetcher(fetchSource).fetch(ACCOUNT_LINK),
            (error) =>
                error instanceof SourceUnavailable &&
                error.status === 429 &&
                error.retryAt! >= before + 3_600_000,
            limited,
        )
    }
})

test("a wait is never longer than a day, whatever a host sends", async () => {
    const DAY_MS = 86_400_000
    const wait = async (headers: Record<string, string>) => {
        const fetchSource = createSourceFetch({
            fetchPage: async () => new Response("", { status: 429, headers }),
            resolveHost: async () => ["93.184.216.34"],
        })
        const error = await fetchSource("https://example.com/").catch(
            (error: unknown) => error,
        )
        assert.ok(error instanceof SourceUnavailable)
        return error.retryAt! - Date.now()
    }
    // Some hosts give the reset in milliseconds.
    const reset = await wait({ "ratelimit-reset": String(Date.now() + 60_000) })
    assert.ok(reset > 50_000 && reset <= 60_000)
    for (const [name, value] of [
        ["ratelimit-reset", "9".repeat(400)],
        ["ratelimit-reset", "999999999"],
        ["retry-after", "99999999999"],
        ["retry-after", "Fri, 01 Jan 2100 00:00:00 GMT"],
    ] as const) {
        const capped = await wait({ [name]: value })
        assert.ok(capped > DAY_MS - 5000 && capped <= DAY_MS)
    }
})
