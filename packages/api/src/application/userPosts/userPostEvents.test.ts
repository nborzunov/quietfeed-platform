import assert from "node:assert/strict"
import { test } from "node:test"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { parseEventPayload } from "../../domain/events/payloads.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import { toggleCollection } from "./toggleCollection.js"
import { toggleUserPostRead } from "./toggleUserPostRead.js"
import { featuresOff } from "../../test/support/featuresOff.js"

const rssLink = "https://example.com/feed"

async function world() {
    const posts = ["a", "b"].map(
        (id) =>
            new Post({
                id,
                rssLink,
                title: id,
                link: `https://example.com/${id}`,
                content: "",
                contentSnippet: "",
                summary: "",
            }),
    )
    const store = await testStorage({
        users: [testUser("ada")],
        sources: [new Source({ rssLink, lastFetchAt: new Date(0) })],
        posts,
        subscriptions: [new Subscription({ userId: "ada", rssLink })],
        userPosts: posts.map(
            (post) =>
                new UserPost({
                    userId: "ada",
                    postId: post.id,
                    rssLink,
                    readState: "unread",
                }),
        ),
    })
    const events = new MemoryEventBus<EventPayloads>()
    return {
        deps: { ...featuresOff, ...store, events, now: () => new Date() },
        events,
    }
}

test("marking a Post read publishes userPost.changed and the new Post unread counts", async () => {
    const { deps, events } = await world()
    await toggleUserPostRead({ userId: "ada", postId: "a" }, deps)
    const changed = events.published.find((e) => e.name === "userPost.changed")
    assert.deepEqual(parseEventPayload("userPost.changed", changed!.payload), {
        userId: "ada",
        postId: "a",
        rssLink,
        read: true,
        favoriteAt: null,
        laterAt: null,
    })
    const unread = events.published.find((e) => e.name === "unread.changed")
    assert.deepEqual(parseEventPayload("unread.changed", unread!.payload), {
        userId: "ada",
        kind: "posts",
        unreadTotal: 1,
        sources: [{ rssLink, unreadCount: 1 }],
    })
})

test("Favorite and Later publish userPost.changed with their times and leave unread counts alone", async () => {
    const { deps, events } = await world()
    await toggleCollection(
        { userId: "ada", postId: "b", collection: "favorite" },
        deps,
    )
    await toggleCollection(
        { userId: "ada", postId: "b", collection: "later" },
        deps,
    )
    const changes = events.published
        .filter((e) => e.name === "userPost.changed")
        .map((e) => parseEventPayload("userPost.changed", e.payload))
    assert.equal(changes.length, 2)
    assert.ok(changes[0]!.favoriteAt)
    assert.equal(changes[0]!.laterAt, null)
    assert.ok(changes[1]!.favoriteAt && changes[1]!.laterAt)
    assert.equal(
        events.published.some((e) => e.name === "unread.changed"),
        false,
    )
})

test("a failing event bus never fails the read or collection change", async () => {
    const { deps } = await world()
    const broken = {
        ...deps,
        events: {
            publish: async () => {
                throw new Error("redis down")
            },
        },
    }
    const post = await toggleUserPostRead(
        { userId: "ada", postId: "a" },
        broken,
    )
    assert.equal(post.readState, "read")
    await toggleCollection(
        { userId: "ada", postId: "a", collection: "later" },
        broken,
    )
})
