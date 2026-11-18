import assert from "node:assert/strict"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import { Source } from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import { getFeed } from "./getFeed.js"
import { previewFeed } from "./previewFeed.js"

const rssLink = "https://example.com/feed"
const now = new Date("2026-11-08T12:00:00Z")

test("a stored feed is previewed newest first", async () => {
    const preview = await previewFeed({
        userId: "user",
        rawRssLink: rssLink,
        now,
    }, {
        sources: sources(),
        subscriptions: subscriptions(),
        posts: postsListedById(),
        userPosts: userPosts(),
        feeds: { fetch: unused },
        transaction: async (work) => work(),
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
        sources: sources(),
        subscriptions: subscriptions(),
        posts: postsListedById(),
        userPosts: userPosts(),
    })

    assert.deepEqual(items.map((item) => item.title), [
        "november",
        "january",
    ])
    assert.equal(items[0]?.link, "https://example.com/zzz")
    assert.equal(items[0]?.content, "")
    assert.equal(items[0]?.contentSnippet, "")
})

function sources(): SourceRepository {
    const source = new Source({ rssLink, title: "Example", lastFetchAt: now })
    return {
        list: unused,
        listByLinks: unused,
        findByLink: async () => source,
        save: unused,
    }
}

function subscriptions(): SubscriptionRepository {
    const subscription = new Subscription({ userId: "user", rssLink })
    return {
        listByUser: unused,
        listByLink: unused,
        find: async () => subscription,
        create: unused,
        delete: unused,
    }
}

function postsListedById(): PostRepository {
    const stored = [
        post("aaa", "2026-01-01T00:00:00Z", "january"),
        post("zzz", "Sun, 08 Nov 2026 12:00:00 GMT", "november"),
    ]
    return {
        countByLinks: unused,
        listByLink: async () => stored,
        listByIds: async () => stored,
        saveAll: unused,
    }
}

function userPosts(): UserPostRepository {
    const stored = [
        new UserPost({ userId: "user", postId: "aaa", rssLink, readState: "unread" }),
        new UserPost({ userId: "user", postId: "zzz", rssLink, readState: "read" }),
    ]
    return {
        find: unused,
        listByUserAndLink: async () => stored,
        countUnreadByLinks: async () => new Map(),
        addMissing: unused,
        update: unused,
    }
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

function unused(): never {
    throw new Error("not used")
}
