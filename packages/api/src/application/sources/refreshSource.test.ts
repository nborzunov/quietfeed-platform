import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import { User } from "../../domain/users/user.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import { subscribeToSource } from "../subscriptions/subscribeToSource.js"
import { InvalidRssLink, refreshSource } from "./refreshSource.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import { postList } from "../../domain/posts/postList.js"

const rssLink = "https://example.com/feed"
const before = new Date("2026-11-08T10:00:00Z")
const now = new Date("2026-11-08T12:00:00Z")

function post(id: string): Post {
    return new Post({
        id,
        rssLink,
        title: id,
        link: `https://example.com/${id}`,
        publishedAt: now,
        content: "",
        contentSnippet: "",
        summary: "",
    })
}

function following(userId: string): Subscription {
    return new Subscription({ userId, rssLink })
}

function fetched(posts: Post[]): FeedFetcher {
    return {
        fetch: async () => ({
            title: "Updated Source",
            fetchedAt: now,
            items: fetchedItems(posts),
        }),
    }
}

test("a failed refresh leaves the Source stale and exposes no partially distributed Posts; retry completes it", async () => {
    const store = memoryRepositories({
        sources: [
            new Source({
                rssLink,
                title: "Original Source",
                lastFetchAt: before,
            }),
        ],
        subscriptions: [following("ada"), following("grace")],
    })
    const feeds = fetched([post("new")])
    const failure = new Error("distribution unavailable")
    const failing = {
        ...store,
        feeds,
        userPosts: {
            ...store.userPosts,
            async addMissing(input: UserPost[]) {
                await store.userPosts.addMissing(input)
                throw failure
            },
        },
    }

    await assert.rejects(refreshSource(rssLink, failing), failure)
    const unchanged = await store.sources.findByLink(rssLink)
    assert.equal(unchanged?.title, "Original Source")
    assert.equal(unchanged?.isStale(now), true)
    assert.deepEqual(await store.posts.listByLink(rssLink), [])
    assert.deepEqual(
        await store.userPosts.listByUserAndLink("ada", rssLink),
        [],
    )
    assert.deepEqual(
        await store.userPosts.listByUserAndLink("grace", rssLink),
        [],
    )

    await refreshSource(
        rssLink,
        { ...store, feeds },
        "manual",
        new Date(Date.now() + 300001),
    )
    assert.equal((await store.sources.findByLink(rssLink))?.isStale(now), false)
    assert.deepEqual(
        (await store.posts.listByLink(rssLink)).map((post) => post.id),
        ["new"],
    )
    assert.equal(
        (await store.userPosts.find("ada", "new"))?.readState,
        "unread",
    )
    assert.equal(
        (await store.userPosts.find("grace", "new"))?.readState,
        "unread",
    )
})

test("refresh distributes new Posts to every subscriber and repeated refresh preserves each reader's state", async () => {
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        posts: [post("older")],
        subscriptions: [following("ada"), following("grace")],
        userPosts: [
            new UserPost({
                userId: "ada",
                postId: "older",
                rssLink,
                readState: "read",
            }),
            new UserPost({
                userId: "grace",
                postId: "older",
                rssLink,
                readState: "unread",
            }),
        ],
    })
    const deps = { ...store, feeds: fetched([post("older"), post("new")]) }

    await refreshSource(rssLink, deps)
    await store.userPosts.setRead("ada", "new", true)
    await refreshSource(rssLink, deps)

    assert.equal(
        (await store.userPosts.find("ada", "older"))?.readState,
        "read",
    )
    assert.equal(
        (await store.userPosts.find("grace", "older"))?.readState,
        "unread",
    )
    assert.equal((await store.userPosts.find("ada", "new"))?.readState, "read")
    assert.equal(
        (await store.userPosts.find("grace", "new"))?.readState,
        "unread",
    )
    // Reading "new" brought it back to the default state, which is not stored.
    assert.equal(
        (await store.userPosts.listByUserAndLink("ada", rssLink)).length,
        1,
    )
    assert.equal(
        (await store.userPosts.listByUserAndLink("grace", rssLink)).length,
        2,
    )
})

test("a failed fetch does not advance Source freshness or remove existing Posts", async () => {
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        posts: [post("older")],
    })
    await assert.rejects(
        refreshSource(rssLink, {
            ...store,
            feeds: {
                fetch: async () => {
                    throw new Error("upstream unavailable")
                },
            },
        }),
        InvalidRssLink,
    )

    assert.equal((await store.sources.findByLink(rssLink))?.isStale(now), true)
    assert.deepEqual(
        (await store.posts.listByLink(rssLink)).map((post) => post.id),
        ["older"],
    )
})

test("a first refresh stores a Source even when it has no subscribers", async () => {
    const store = memoryRepositories()
    await refreshSource(rssLink, { ...store, feeds: fetched([post("first")]) })

    assert.equal(
        (await store.sources.findByLink(rssLink))?.title,
        "Updated Source",
    )
    assert.deepEqual(
        (await store.posts.listByLink(rssLink)).map((post) => post.id),
        ["first"],
    )
})

test("a scheduled refresh of a missing (erased) Source stores and fetches nothing", async () => {
    const store = memoryRepositories()
    let fetches = 0
    const feeds = fetched([post("first")])
    await refreshSource(
        rssLink,
        {
            ...store,
            feeds: {
                fetch: (...args: Parameters<typeof feeds.fetch>) => {
                    fetches++
                    return feeds.fetch(...args)
                },
            },
        },
        "automatic",
    )
    assert.equal(await store.sources.findByLink(rssLink), null)
    assert.deepEqual(await store.posts.listByLink(rssLink), [])
    assert.equal(fetches, 0)
})

test("a new subscription starts caught up and subsequently discovered Posts start unread", async () => {
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        posts: [post("historical")],
        users: [
            new User({
                id: "ada",
                email: "ada@example.com",
                createdAt: before,
            }),
        ],
    })
    await subscribeToSource(
        { rawRssLink: rssLink, userId: "ada" },
        {
            ...store,
            sourceLinks: { resolve: async () => rssLink },
        },
    )
    assert.equal(
        (await store.userPosts.find("ada", "historical"))?.readState,
        "read",
    )

    await refreshSource(rssLink, {
        ...store,
        feeds: fetched([post("historical"), post("new")]),
    })
    assert.equal(
        (await store.userPosts.find("ada", "historical"))?.readState,
        "read",
    )
    assert.equal(
        (await store.userPosts.find("ada", "new"))?.readState,
        "unread",
    )
})

test("resubscribing retains prior unread and collections; posts discovered while away start read", async () => {
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        posts: [post("old")],
        subscriptions: [following("ada")],
        users: [
            new User({
                id: "ada",
                email: "ada@example.com",
                createdAt: before,
            }),
        ],
        userPosts: [
            new UserPost({
                userId: "ada",
                postId: "old",
                rssLink,
                readState: "unread",
                favoriteAt: before,
                laterAt: before,
            }),
        ],
    })
    await store.subscriptions.delete("ada", rssLink)
    await refreshSource(rssLink, {
        ...store,
        feeds: fetched([post("old"), post("while-away")]),
    })
    await subscribeToSource(
        { userId: "ada", rawRssLink: rssLink },
        { ...store, sourceLinks: { resolve: async () => rssLink } },
    )
    assert.equal(
        (await store.userPosts.find("ada", "old"))?.readState,
        "unread",
    )
    assert.equal(
        (await store.userPosts.find("ada", "while-away"))?.readState,
        "read",
    )
    for (const list of ["favorite", "later"] as const)
        assert.equal(
            await store.userPosts.countList(
                postList({ userId: "ada", scope: { list } }),
            ),
            1,
        )
})

test("a refresh asks to archive the Source image and images of newly stored Posts only", async () => {
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        subscriptions: [following("ada")],
    })
    const requested: string[][] = []
    let items = [
        new Post({
            ...post("one"),
            imageUrl: "https://cdn.example/one.png",
            content: '<img src="/inline/one.jpg">',
        }),
    ]
    const deps = {
        ...store,
        feeds: {
            fetch: async () => ({
                title: "Source",
                imageUrl: "https://cdn.example/logo.png",
                fetchedAt: now,
                items: fetchedItems(items),
            }),
        },
        images: {
            async request(urls: string[]) {
                requested.push(urls)
            },
        },
    }

    await refreshSource(rssLink, deps, "manual", now)
    assert.deepEqual(requested, [
        [
            "https://cdn.example/logo.png",
            "https://cdn.example/one.png",
            "https://example.com/inline/one.jpg",
        ],
    ])

    items = [
        ...items,
        new Post({ ...post("two"), imageUrl: "https://cdn.example/two.png" }),
    ]
    await refreshSource(
        rssLink,
        deps,
        "manual",
        new Date(now.getTime() + 60 * 60 * 1000),
    )
    assert.deepEqual(requested[1], [
        "https://cdn.example/logo.png",
        "https://cdn.example/two.png",
    ])
})

/** `count` dated Posts, newest first: Post `n` is `n + 1` hours old. */
function feedOf(count: number): Post[] {
    return Array.from(
        { length: count },
        (_, n) =>
            new Post({
                id: `p${n}`,
                rssLink,
                title: `p${n}`,
                link: `https://example.com/p${n}`,
                publishedAt: new Date(before.getTime() - (n + 1) * 3_600_000),
                content: "",
                contentSnippet: "",
                summary: "",
            }),
    )
}

async function storedIds(store: ReturnType<typeof memoryRepositories>) {
    return new Set((await store.posts.listByLink(rssLink)).map((p) => p.id))
}

for (const mode of ["preview", "manual", "automatic"] as const)
    test(`a ${mode} crawl of a feed with 1,005 dated items stores its 1,000 newest`, async () => {
        const store = memoryRepositories({
            sources: [new Source({ rssLink, lastFetchAt: before })],
            subscriptions: [following("ada")],
        })
        const feed = feedOf(1_005)

        await refreshSource(
            rssLink,
            { ...store, feeds: fetched(feed) },
            mode,
            now,
        )

        const stored = await storedIds(store)
        assert.equal(stored.size, 1_000)
        assert.deepEqual(stored, new Set(feed.slice(0, 1_000).map((p) => p.id)))
    })

test("a crawl stores at most the configured cap of newest Posts", async () => {
    const store = memoryRepositories({})
    const feed = feedOf(5).reverse()

    await refreshSource(rssLink, {
        ...store,
        feeds: fetched(feed),
        olderPostsCap: 2,
    })

    assert.deepEqual(await storedIds(store), new Set(["p0", "p1"]))
})

test("a feed that lists the oldest first stores its 1,000 newest, and a new item at the end is stored alone", async () => {
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        subscriptions: [following("ada")],
    })
    const feed = feedOf(1_005).reverse()
    await refreshSource(
        rssLink,
        { ...store, feeds: fetched(feed) },
        "manual",
        now,
    )
    assert.deepEqual(
        await storedIds(store),
        new Set(feedOf(1_000).map((p) => p.id)),
    )

    const unread = async () =>
        new Set(
            (await store.userPosts.listByUserAndLink("ada", rssLink))
                .filter((entry) => entry.readState === "unread")
                .map((entry) => entry.postId),
        )
    const unreadBefore = await unread()
    const fresh = new Post({ ...post("fresh"), publishedAt: now })
    await refreshSource(
        rssLink,
        { ...store, feeds: fetched([...feed, fresh]) },
        "manual",
        new Date(now.getTime() + 3_600_000),
    )

    const stored = await storedIds(store)
    assert.equal(stored.size, 1_001)
    assert.ok(stored.has("fresh"))
    for (const id of ["p1000", "p1001", "p1002", "p1003", "p1004"])
        assert.ok(!stored.has(id))
    const unreadAfter = await unread()
    assert.deepEqual(
        [...unreadAfter].filter((id) => !unreadBefore.has(id)),
        ["fresh"],
    )
})

test("a crawl of a feed with no dates stores its first items in feed order", async () => {
    const store = memoryRepositories({})
    const feed = Array.from({ length: 1_005 }, (_, n) => {
        const { publishedAt: _publishedAt, ...rest } = post(`u${n}`)
        return new Post(rest)
    })

    await refreshSource(rssLink, { ...store, feeds: fetched(feed) })

    assert.deepEqual(
        await storedIds(store),
        new Set(feed.slice(0, 1_000).map((p) => p.id)),
    )
})

test("a feed that drops a recent item never brings back the Post the cap left out", async () => {
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        subscriptions: [following("ada")],
    })
    const feed = feedOf(1_001)
    await refreshSource(
        rssLink,
        { ...store, feeds: fetched(feed) },
        "manual",
        now,
    )
    assert.ok(!(await storedIds(store)).has("p1000"))

    await refreshSource(
        rssLink,
        { ...store, feeds: fetched(feed.slice(1)) },
        "manual",
        new Date(now.getTime() + 3_600_000),
    )

    assert.ok(!(await storedIds(store)).has("p1000"))
    assert.equal(await store.userPosts.find("ada", "p1000"), null)
})

test("a stored Post the cap leaves out still takes the feed's corrections, and is not new", async () => {
    const stored = feedOf(3)
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        posts: stored,
        subscriptions: [following("ada")],
    })
    const corrected = new Post({ ...stored[2]!, title: "Corrected" })

    await refreshSource(
        rssLink,
        {
            ...store,
            feeds: fetched([stored[0]!, stored[1]!, corrected]),
            olderPostsCap: 2,
        },
        "manual",
        now,
    )

    const [post] = await store.posts.listByIds(["p2"])
    assert.equal(post?.title, "Corrected")
    assert.notEqual(
        (await store.userPosts.find("ada", "p2"))?.readState,
        "unread",
    )
})

test("no Post ranks 0th: a rank below 1 has no publication time", async () => {
    const store = memoryRepositories({ posts: feedOf(3) })

    assert.equal(await store.posts.newestPublishedAt(rssLink, 0), undefined)
    assert.deepEqual(
        await store.posts.newestPublishedAt(rssLink, 1),
        feedOf(1)[0]!.publishedAt,
    )
})
