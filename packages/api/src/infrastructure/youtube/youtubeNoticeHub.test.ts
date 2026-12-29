import assert from "node:assert/strict"
import { test } from "node:test"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { publicApiUrl } from "./youtubeNoticeHub.js"

test("Notices need an address the hub can reach", () => {
    assert.equal(
        publicApiUrl("https://app.example.com/api/"),
        "https://app.example.com/api",
    )
    for (const url of [
        "http://app.example.com/api",
        "http://localhost:5173/api",
        "https://localhost/api",
        "https://192.168.1.4/api",
        "https://api.railway.internal",
        "/api",
    ])
        assert.equal(publicApiUrl(url), undefined, url)
})

test("a check after a Notice asks for the feed at an address of its own", async () => {
    const link =
        "https://www.youtube.com/feeds/videos.xml?channel_id=UCQXaIyeRqHjK9EK41b8J3yQ"
    const asked: string[] = []
    const reader = new RssFeedFetcher(async (input) => {
        asked.push(String(input))
        return new Response(
            `<feed xmlns="http://www.w3.org/2005/Atom"><title>Channel</title></feed>`,
        )
    })
    const existingSourceImageUrl = "https://yt3.googleusercontent.com/a"
    await reader.fetch(link, { existingSourceImageUrl })
    await reader.fetch(link, { existingSourceImageUrl, pastCache: true })
    assert.equal(asked[0], link)
    assert.match(
        asked[1] ?? "",
        /\?channel_id=UCQXaIyeRqHjK9EK41b8J3yQ&at=\d+$/,
    )
})
