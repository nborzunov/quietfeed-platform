import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import { getFeed } from "./getFeed.js"
import { previewFeed } from "./previewFeed.js"
import { resolveSourceLink } from "../sources/resolveSourceLink.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"

const rssLink = "https://example.com/feed"
const now = new Date("2026-11-08T12:00:00Z")

test("a stored feed is previewed newest first", async () => {
    const preview = await previewFeed({
        userId: "user",
        rawRssLink: rssLink,
        now,
    }, {
        ...storedFeed(),
        sourceLinks: { resolve: resolveSourceLink },
        feeds: { fetch: async () => ({ title: "Example", fetchedAt: now, items: [] }) },
    })

    assert.deepEqual(preview.posts.map((post) => post.title), [
        "november",
        "january",
    ])
})

test("an open feed lists posts newest first", async () => {
    const items = await getFeed({
        userId: "user",
        rawRssLink: rssLink,
    }, {
        ...storedFeed(),
        sourceLinks: { resolve: resolveSourceLink },
    })

    assert.deepEqual(items.map((item) => item.title), [
        "november",
        "january",
    ])
    assert.equal(items[0]?.link, "https://example.com/zzz")
    assert.equal(items[0]?.content, "")
    assert.equal(items[0]?.contentSnippet, "")
})

function storedFeed() {
    return memoryRepositories({
        sources: [new Source({ rssLink, title: "Example", lastFetchAt: now })],
        subscriptions: [new Subscription({ userId: "user", rssLink })],
        posts: [
            post("aaa", "2026-01-01T00:00:00Z", "january"),
            post("zzz", "Sun, 08 Nov 2026 12:00:00 GMT", "november"),
        ],
        userPosts: [
            new UserPost({ userId: "user", postId: "aaa", rssLink, readState: "unread" }),
            new UserPost({ userId: "user", postId: "zzz", rssLink, readState: "read" }),
        ],
    })
}

function post(id: string, pubDate: string, title: string): Post {
    return new Post({
        id,
        rssLink,
        title,
        link: `https://example.com/${id}`,
        pubDate,
        content: "",
        contentSnippet: "",
        summary: "",
    })
}
