import { test } from "node:test"
import assert from "node:assert/strict"
import { UserPost } from "./userPost.js"
test("personal collections are independent and survive read changes", () => {
    const post = new UserPost({
        userId: "a",
        postId: "p",
        rssLink: "https://feed",
        readState: "unread",
    })
    const saved = post
        .toggleCollection("favorite", new Date("2026-01-01"))
        .toggleCollection("later", new Date("2026-01-02"))
        .toggleRead()
    assert.equal(saved.readState, "read")
    assert.equal(saved.favoriteAt?.toISOString(), "2026-01-01T00:00:00.000Z")
    assert.equal(saved.laterAt?.toISOString(), "2026-01-02T00:00:00.000Z")
    assert.equal(saved.toggleCollection("later").laterAt, undefined)
    assert.equal(post.favoriteAt, undefined)
})
