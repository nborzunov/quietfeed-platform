import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import { User } from "../../domain/users/user.js"
import { replacing, testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import type { ImageArchiveOptions } from "../images/imageArchive.js"
import { subscribeToSource } from "../subscriptions/subscribeToSource.js"
import { InvalidRssLink, refreshSource } from "./refreshSource.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import { postList } from "../../domain/posts/postList.js"
import { featuresOff } from "../../test/support/featuresOff.js"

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
    const store = await testStorage({
        sources: [
            new Source({
                rssLink,
                title: "Original Source",
                lastFetchAt: before,
            }),
        ],
        users: [testUser("ada"), testUser("grace")],
        subscriptions: [following("ada"), following("grace")],
    })
    const feeds = fetched([post("new")])
    const failure = new Error("distribution unavailable")
    const failing = {
        ...featuresOff,
        ...store,
        feeds,
        userPosts: replacing(store.userPosts, {
            async addMissing(input: UserPost[]) {
                await store.userPosts.addMissing(input)
                throw failure
            },
        }),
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
        { ...featuresOff, ...store, feeds },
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
    const store = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        posts: [post("older")],
        users: [testUser("ada"), testUser("grace")],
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
    const deps = {
        ...featuresOff,
        ...store,
        feeds: fetched([post("older"), post("new")]),
    }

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
    const store = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        posts: [post("older")],
    })
    await assert.rejects(
        refreshSource(rssLink, {
            ...featuresOff,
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
    const store = await testStorage()
    await refreshSource(rssLink, {
        ...featuresOff,
        ...store,
        feeds: fetched([post("first")]),
    })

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
    const store = await testStorage()
    let fetches = 0
    const feeds = fetched([post("first")])
    await refreshSource(
        rssLink,
        {
            ...featuresOff,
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
    const store = await testStorage({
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
            ...featuresOff,
            ...store,
            sourceLinks: { resolve: async () => rssLink },
        },
    )
    assert.equal(
        (await store.userPosts.find("ada", "historical"))?.readState,
        "read",
    )

    await refreshSource(rssLink, {
        ...featuresOff,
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
    const store = await testStorage({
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
        ...featuresOff,
        ...store,
        feeds: fetched([post("old"), post("while-away")]),
    })
    await subscribeToSource(
        { userId: "ada", rawRssLink: rssLink },
        {
            ...featuresOff,
            ...store,
            sourceLinks: { resolve: async () => rssLink },
        },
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

test("a refresh says how each image is shown, so it is stored only in the sizes it needs (#80)", async () => {
    const store = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        users: [testUser("ada")],
        subscriptions: [following("ada")],
    })
    const asked: ImageArchiveOptions[] = []
    const items = [
        new Post({
            ...post("one"),
            imageUrl: "https://cdn.example/one.png",
            content:
                '<img src="/inline/one.jpg"><img src="https://cdn.example/one.png">',
        }),
    ]
    await refreshSource(
        rssLink,
        {
            ...featuresOff,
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
                async request(_urls: string[], options?: ImageArchiveOptions) {
                    if (options) asked.push(options)
                },
            },
        },
        "manual",
        now,
    )
    assert.deepEqual(
        [...(asked[0]?.uses ?? [])],
        [
            ["https://cdn.example/logo.png", ["artwork"]],
            ["https://cdn.example/one.png", ["artwork", "inline"]],
            ["https://example.com/inline/one.jpg", ["inline"]],
        ],
    )
})

test("a refresh asks to archive the Source image and images of newly stored Posts only", async () => {
    const store = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: before })],
        users: [testUser("ada")],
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
        ...featuresOff,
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
