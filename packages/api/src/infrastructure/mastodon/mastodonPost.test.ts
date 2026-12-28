import assert from "node:assert/strict"
import { test } from "node:test"
import { mastodonPost } from "./mastodonPost.js"

test("a status of 1 MB of unfinished quote lines is read at once", () => {
    const status = {
        id: "1",
        uri: "https://m.example/users/a/statuses/1",
        url: "https://m.example/@a/1",
        created_at: "2026-12-28T10:00:00.000Z",
        account: { id: "7" },
        content: '<p class="quote-inline">'.repeat(42_000),
        quote: { quoted_status: { id: "2", content: "<p>Quoted</p>" } },
    }
    const started = performance.now()
    mastodonPost({ origin: "https://m.example", id: "7" }, status as never)
    const took = performance.now() - started
    assert.ok(took < 1_500, `${Math.round(took)} ms`)
})
