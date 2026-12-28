import assert from "node:assert/strict"
import { test } from "node:test"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { NoFeedFound } from "../../domain/sources/source.js"
import { SiteFeedPages } from "./siteFeedPages.js"

/** Answers only when the request is given up. */
const never: typeof fetch = (_, init) =>
    new Promise((_, reject) =>
        init!.signal!.addEventListener("abort", () =>
            reject(init!.signal!.reason),
        ),
    )

test("a slow page and slow addresses end within one budget", async () => {
    await assert.rejects(
        new SiteFeedPages(never, undefined, 30).feedsAt("https://slow.example"),
        SourceUnavailable,
    )
    let asked = 0
    const slowPaths: typeof fetch = async (...args) => {
        asked += 1
        return asked === 1
            ? new Response("<!doctype html><html></html>")
            : never(...args)
    }
    await assert.rejects(
        new SiteFeedPages(slowPaths, undefined, 30).feedsAt(
            "https://slow.example",
        ),
        NoFeedFound,
    )
    assert.equal(asked, 2)
})

test("feed links are read against the address a redirect ended at", async () => {
    const redirected: typeof fetch = async () =>
        Object.defineProperty(
            new Response(
                '<html><link rel="alternate" type="application/rss+xml" href="feed.xml"></html>',
            ),
            "url",
            { value: "https://new.example/blog/" },
        )
    assert.deepEqual(
        await new SiteFeedPages(redirected).feedsAt("https://old.example"),
        { rssLink: "https://new.example/blog/feed.xml" },
    )
})
