import assert from "node:assert/strict"
import { test } from "node:test"
import { Subscription } from "../subscriptions/subscription.js"
import { UserPost } from "../userPosts/userPost.js"
import { discoveredPosts, newPostTargets } from "./newPosts.js"

const rssLink = "https://example.com/feed"
const created = (userId: string, postId: string, read = false) =>
    new UserPost({
        userId,
        postId,
        rssLink,
        readState: read ? "read" : "unread",
    })
const notifying = (userId: string, notify = true) =>
    new Subscription({ userId, rssLink, notify })

test("only UserPosts created unread count as started unread, grouped per reader and Source", () => {
    assert.deepEqual(
        discoveredPosts([
            created("ada", "p1"),
            created("ada", "p2"),
            created("grace", "p1"),
            created("lin", "p1", true),
        ]),
        [
            { userId: "ada", rssLink, postIds: ["p1", "p2"] },
            { userId: "grace", rssLink, postIds: ["p1"] },
        ],
    )
})

test("three new Posts notify individually and four form a burst", () => {
    const postIds = ["p1", "p2", "p3", "p4"]
    const three = { userId: "ada", rssLink, postIds: postIds.slice(0, 3) }
    const subscription = notifying("ada")
    assert.deepEqual(
        newPostTargets(three, subscription),
        three.postIds.map((postId) => ({ type: "new_post", postId, rssLink })),
    )
    assert.deepEqual(newPostTargets({ ...three, postIds }, subscription), [
        { type: "new_posts_burst", rssLink, postIds },
    ])
})

test("no notifications without Notify, without an active Subscription or for someone else's", () => {
    const group = { userId: "ada", rssLink, postIds: ["p1"] }
    assert.deepEqual(newPostTargets(group, null), [])
    assert.deepEqual(newPostTargets(group, notifying("ada", false)), [])
    assert.deepEqual(newPostTargets(group, notifying("ada").remove()), [])
    assert.deepEqual(newPostTargets(group, notifying("grace")), [])
})
