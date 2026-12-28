import assert from "node:assert/strict"
import { test } from "node:test"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { Notification } from "../../domain/notifications/notification.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import {
    InvalidUserPost,
    MissingUserPost,
    UserPost,
} from "../../domain/userPosts/userPost.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import { saveUserPostPlayback } from "./saveUserPostPlayback.js"
import { toggleUserPostRead } from "./toggleUserPostRead.js"
import { featuresOff } from "../../test/support/featuresOff.js"

const rssLink = "https://www.youtube.com/feeds/videos.xml?channel_id=c"
const now = new Date("2026-11-29T10:00:00Z")

async function world(kind: "video" | "posts" = "video") {
    const store = await testStorage({
        users: [testUser("ada")],
        sources: [new Source({ rssLink, kind, lastFetchAt: now })],
        notifications: [
            new Notification({
                id: "n1",
                userId: "ada",
                target: { type: "new_post", postId: "v", rssLink },
                createdAt: now,
            }),
        ],
        posts: [
            new Post({
                id: "v",
                rssLink,
                title: "A video",
                link: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
                content: "",
                contentSnippet: "",
                summary: "",
            }),
        ],
        subscriptions: [new Subscription({ userId: "ada", rssLink })],
        userPosts: [
            new UserPost({
                userId: "ada",
                postId: "v",
                rssLink,
                readState: "unread",
            }),
        ],
    })
    const events = new MemoryEventBus<EventPayloads>()
    return {
        deps: { ...featuresOff, ...store, events, now: () => now },
        events,
    }
}

const save = async (
    deps: Awaited<ReturnType<typeof world>>["deps"],
    position: number,
    duration = 1000,
) =>
    (
        await saveUserPostPlayback(
            { userId: "ada", postId: "v", position, duration },
            deps,
        )
    ).userPost

test("saving an unfinished position keeps the Post unread and announces nothing", async () => {
    const { deps, events } = await world()
    const saved = await save(deps, 300)
    assert.equal(saved.readState, "unread")
    assert.deepEqual(saved.playback, {
        position: 300,
        duration: 1000,
        updatedAt: now,
    })
    assert.deepEqual(
        (await deps.userPosts.find("ada", "v"))?.playback?.position,
        300,
    )
    assert.deepEqual(events.published, [])
})

test("reaching about 90% reads the Post and announces the read change", async () => {
    const { deps, events } = await world()
    await save(deps, 500)
    const { userPost: saved, finished } = await saveUserPostPlayback(
        { userId: "ada", postId: "v", position: 905, duration: 1000 },
        deps,
    )
    assert.equal(finished, true)
    assert.equal(saved.readState, "read")
    assert.equal((await deps.userPosts.find("ada", "v"))?.readState, "read")
    // As `m` would: its Notification is read, and every tab hears about both.
    assert.ok((await deps.notifications.findById("ada", "n1"))?.readAt)
    assert.deepEqual(
        events.published.map((event) => event.name),
        ["unread.changed", "userPost.changed", "unread.changed"],
    )
})

test("an article keeps no playback position", async () => {
    const { deps } = await world("posts")
    await assert.rejects(save(deps, 10), InvalidUserPost)
    assert.equal((await deps.userPosts.find("ada", "v"))?.playback, undefined)
})

test("m changes the read state whatever the progress and keeps the position", async () => {
    const { deps } = await world()
    await save(deps, 300)
    const read = await toggleUserPostRead({ userId: "ada", postId: "v" }, deps)
    assert.equal(read.readState, "read")
    assert.equal(read.playback?.position, 300)
    const unread = await toggleUserPostRead(
        { userId: "ada", postId: "v" },
        deps,
    )
    assert.equal(unread.readState, "unread")
    assert.equal(unread.playback?.position, 300)
    // Playing on past the end of a Post marked unread after it finished keeps it unread.
    await save(deps, 950)
    await toggleUserPostRead({ userId: "ada", postId: "v" }, deps)
    assert.equal((await save(deps, 980)).readState, "unread")
})

test("another reader's Post is not theirs to save", async () => {
    const { deps } = await world()
    await assert.rejects(
        saveUserPostPlayback(
            { userId: "eve", postId: "v", position: 1, duration: 10 },
            deps,
        ),
        MissingUserPost,
    )
})
