import { deepEqual, equal } from "node:assert/strict"
import { test } from "node:test"
import { createSourceFetch } from "../rss/sourceTransport.js"
import { crawlerUserAgent } from "./crawlerUserAgent.js"

test("crawler identity follows source requests across redirects", async () => {
    const userAgent = crawlerUserAgent("https://reader.example")
    equal(userAgent, "MediaCrawler/1.0 (+https://reader.example/privacy)")
    const agents: (string | null)[] = []
    const request = createSourceFetch({
        userAgent,
        resolveHost: async () => ["93.184.216.34"],
        fetchPage: async (_input, init) => {
            const headers = new Headers(init?.headers)
            agents.push(headers.get("user-agent"))
            equal(headers.get("accept"), "application/rss+xml")
            if (agents.length === 1)
                return Response.redirect("https://feed.example/rss", 302)
            return new Response("<rss/>")
        },
    })
    await request("https://source.example/feed", {
        headers: { accept: "application/rss+xml", "user-agent": "other" },
    })
    deepEqual(agents, [userAgent, userAgent])
})

test("the Spotify show compatibility agent stays on Spotify show requests", async () => {
    const userAgent = crawlerUserAgent("https://reader.example")
    const agents: (string | null)[] = []
    const request = createSourceFetch({
        userAgent,
        resolveHost: async () => ["93.184.216.34"],
        fetchPage: async (_input, init) => {
            agents.push(new Headers(init?.headers).get("user-agent"))
            if (agents.length === 1)
                return Response.redirect(
                    "https://example.com/show/4rOoJ6Egrf8K2IrywzwOMk",
                    302,
                )
            return new Response("<html/>")
        },
    })
    await request("https://open.spotify.com/show/4rOoJ6Egrf8K2IrywzwOMk")
    deepEqual(agents, ["Mozilla/5.0", userAgent])
})
