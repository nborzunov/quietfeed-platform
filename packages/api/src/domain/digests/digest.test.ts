import assert from "node:assert/strict"
import { test } from "node:test"
import { Digest, InvalidDigest } from "./digest.js"

const start = new Date("2026-11-22T00:00:00.000Z")
const end = new Date("2026-11-23T00:00:00.000Z")
const input = {
    id: "d1",
    userId: "u",
    frequency: "daily" as const,
    periodStart: start,
    periodEnd: end,
    createdAt: end,
    posts: [
        { postId: "b", rssLink: "s" },
        { postId: "a", rssLink: "s" },
    ],
}

test("a Digest is a fixed, ordered list of at least one Post", () => {
    const digest = new Digest(input)
    assert.equal(digest.postCount, 2)
    assert.deepEqual(digest.posts, [
        { postId: "b", rssLink: "s", position: 0 },
        { postId: "a", rssLink: "s", position: 1 },
    ])
    assert.throws(() => new Digest({ ...input, posts: [] }), InvalidDigest)
    assert.throws(
        () =>
            new Digest({ ...input, posts: [...input.posts, input.posts[0]!] }),
        InvalidDigest,
    )
    assert.throws(
        () => new Digest({ ...input, periodEnd: start }),
        InvalidDigest,
    )
    assert.throws(
        () => new Digest({ ...input, frequency: "hourly" as never }),
        InvalidDigest,
    )
})
