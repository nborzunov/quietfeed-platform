import assert from "node:assert/strict"
import { test } from "node:test"
import { notificationItem } from "./index.js"

test("burst notifications need more than three Posts and Digest previews at most three titles", () => {
    const base = {
        notificationId: "n",
        createdAt: "2026-11-23T12:00:00.000Z",
        readAt: null,
    }
    assert.equal(
        notificationItem.safeParse({
            ...base,
            type: "new_posts_burst",
            source: { rssLink: "s" },
            postCount: 3,
        }).success,
        false,
    )
    assert.equal(
        notificationItem.safeParse({
            ...base,
            type: "digest",
            digest: {
                digestId: "d1",
                frequency: "daily",
                periodStart: "2026-11-22T12:00:00.000Z",
                periodEnd: "2026-11-23T12:00:00.000Z",
                postCount: 4,
                titles: ["a", "b", "c", "d"],
            },
        }).success,
        false,
    )
})
