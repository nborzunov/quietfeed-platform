import assert from "node:assert/strict"
import { test } from "node:test"
import { isPersonalFeed, withoutPersonalPart } from "./personalFeed.js"

const personal = [
    "https://www.patreon.com/rss/show?auth=made-up-token",
    "https://patreon.com/rss/show?show=1&auth=made-up-token",
    "http://WWW.Patreon.com//rss/show?auth=made-up-token&show=1",
    "www.patreon.com/rss/show?auth=made-up-token",
    "https://pinecast.com/feed/show/sub/made-up-token",
    "https://anchor.fm/s/1/podcast/auth/made-up-token",
]

test("the addresses platforms give one member are personal, and lose their secret", () => {
    for (const link of personal) {
        assert.equal(isPersonalFeed(link), true, link)
        const safe = withoutPersonalPart(link, "removed-1")
        assert.doesNotMatch(safe, /made-up-token/)
        assert.equal(isPersonalFeed(safe), true, safe)
    }
})

test("ordinary feeds are not personal, whatever their address holds", () => {
    for (const link of [
        "https://blog.example/feed?auth=made-up-token",
        "https://feeds.example/0f8fad5b-d9cb-469f-a165-70867728950e?key=1&format=rss",
        "https://www.patreon.com/show",
        "https://anchor.fm/s/1/podcast/rss",
        "https://pinecast.com/feed/show",
        "https://notpatreon.com/rss/show?auth=made-up-token",
        "nonsense",
    ]) {
        assert.equal(isPersonalFeed(link), false, link)
        assert.equal(withoutPersonalPart(link, "removed"), link)
    }
})
