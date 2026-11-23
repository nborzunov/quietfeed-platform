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

test("the unread rule: 3 new Posts notify one by one, 4 become one burst", () => {
    const three = { userId: "ada", rssLink, postIds: ["p1", "p2", "p3"] }
    assert.deepEqual(
        newPostTargets(three, notifying("ada")).map((t) => t.type),
        ["new_post", "new_post", "new_post"],
    )
    const four = { ...three, postIds: [...three.postIds, "p4"] }
    assert.deepEqual(newPostTargets(four, notifying("ada")), [
        { type: "new_posts_burst", rssLink, postIds: ["p1", "p2", "p3", "p4"] },
    ])
})

test("no notifications without Notify, without an active Subscription or for someone else's", () => {
    const group = { userId: "ada", rssLink, postIds: ["p1"] }
    assert.deepEqual(newPostTargets(group, null), [])
    assert.deepEqual(newPostTargets(group, notifying("ada", false)), [])
    assert.deepEqual(newPostTargets(group, notifying("ada").remove()), [])
    assert.deepEqual(newPostTargets(group, notifying("grace")), [])
})
