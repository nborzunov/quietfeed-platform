import assert from "node:assert/strict"
import { test } from "node:test"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { InvalidRawRssLink } from "../../domain/sources/source.js"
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
        // It may well have one: "no feed" would make a reader give up.
        SourceUnavailable,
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

/** A homepage that announces nothing, and the paths that answer. */
function quietSite(paths: Record<string, number | string>) {
    const asked: string[] = []
    const fetchPage: typeof fetch = async (input) => {
        const { pathname } = new URL(String(input))
        asked.push(pathname)
        if (pathname === "/")
            return new Response("<!doctype html><html></html>")
        const answer = paths[pathname] ?? 404
        if (typeof answer === "string") return new Response(answer)
        throw new SourceUnavailable(
            `HTTP ${answer}`,
            answer === 429 ? 5000 : undefined,
            false,
            answer,
        )
    }
    return { pages: new SiteFeedPages(fetchPage), asked }
}

test("a site that asks us to wait is asked nothing more, and says so", async () => {
    const { pages, asked } = quietSite({ "/feed": 429 })
    await assert.rejects(
        pages.feedsAt("https://busy.example"),
        (error) =>
            error instanceof SourceUnavailable &&
            error.status === 429 &&
            error.retryAt === 5000,
    )
    assert.deepEqual(asked, ["/", "/feed"])
})

test("an address that is down does not hide a feed at another, nor pass for none", async () => {
    const xml = "<rss version='2.0'><channel><title>B</title></channel></rss>"
    const found = await quietSite({
        "/feed": 503,
        "/rss.xml": xml,
    }).pages.feedsAt("https://down.example")
    assert.ok("rssLink" in found)
    assert.equal(found.rssLink, "https://down.example/rss.xml")
    await assert.rejects(
        quietSite({ "/feed": 503 }).pages.feedsAt("https://down.example"),
        (error) => error instanceof SourceUnavailable && error.status === 503,
    )
})

test("a common address that leads nowhere valid does not end the search", async () => {
    const xml = "<rss version='2.0'><channel><title>B</title></channel></rss>"
    const fetchPage: typeof fetch = async (input) => {
        const { pathname } = new URL(String(input))
        if (pathname === "/feed") throw new InvalidRawRssLink()
        return new Response(
            pathname === "/" ? "<!doctype html><html></html>" : xml,
        )
    }
    const found = await new SiteFeedPages(fetchPage).feedsAt(
        "https://blog.example",
    )
    assert.ok("rssLink" in found)
    assert.equal(found.rssLink, "https://blog.example/rss.xml")
})
