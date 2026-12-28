import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { RssFeedFetcher } from "../infrastructure/rss/rssFeedFetcher.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { featuresOff } from "../test/support/featuresOff.js"
import { siteSources, type Answer } from "../test/support/siteReplay.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"

const feed = (title: string) =>
    `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title>
    <item><guid>${title}-1</guid><title>Hello</title><link>https://blog.example/hello</link></item>
    </channel></rss>`
const page = (head: string) =>
    `<!doctype html><html><head><title>Blog</title>${head}</head><body><p>Hi</p></body></html>`
const alternate = (href: string, title = "", type = "application/rss+xml") =>
    `<link rel="alternate" type="${type}" title="${title}" href="${href}">`

/** A reader previewing links on a site that answers with `answers`, by address. */
async function site(t: TestContext, answers: Record<string, Answer>) {
    const fetchSource = siteSources((address) => answers[address.href])
    const reader = new RssFeedFetcher(fetchSource)
    const store = await testStorage({ users: [testUser("ada")] })
    const deps: FeedDeps = {
        ...featuresOff,
        ...store,
        now: () => new Date(),
        sourceLinks: reader,
        feedPages: reader,
        feeds: reader,
    }
    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, async (token) => token),
    )
    const send = (url: string, rawRssLink: string) =>
        app.inject({
            method: "POST",
            url,
            headers: { cookie: "session=ada" },
            payload: { userId: "ada", rawRssLink },
        })
    return {
        preview: (link: string) => send("/feed/preview", link),
        subscribe: (link: string) => send("/feed", link),
        calls: fetchSource.calls,
        store,
    }
}

test("a homepage with one feed previews it, as the same Source its feed link gives", async (t) => {
    const { preview, subscribe, store } = await site(t, {
        "https://blog.example/": page(alternate("/feed/", "Blog")),
        "https://blog.example/feed": feed("Blog"),
    })
    const found = await preview("https://blog.example")
    assert.equal(found.statusCode, 200)
    assert.equal(found.json().rssLink, "https://blog.example/feed")
    assert.equal(found.json().feedTitle, "Blog")
    assert.equal(found.json().posts.length, 1)
    const direct = await preview("https://blog.example/feed/")
    assert.equal(direct.json().rssLink, found.json().rssLink)
    assert.equal((await subscribe(found.json().rssLink)).statusCode, 200)
    // The page itself never becomes a Source.
    assert.equal(await store.sources.findByLink("https://blog.example"), null)
})

test("several feeds are offered by title, without reading them", async (t) => {
    const { preview, calls } = await site(t, {
        "https://blog.example/2026/hello": page(
            '<base href="https://blog.example/">' +
                alternate("feed", "All posts") +
                alternate("comments/feed", "Comments") +
                alternate(
                    "https://cdn.example/pod.xml",
                    "Podcast",
                    "application/atom+xml",
                ) +
                alternate("/feed/", "The same again") +
                alternate("javascript:void 0", "Not a link") +
                '<link rel="alternate" hreflang="de" href="/de">',
        ),
        "https://blog.example/comments/feed": feed("Comments"),
    })
    const found = await preview("https://blog.example/2026/hello")
    assert.deepEqual(found.json(), {
        ok: true,
        choices: [
            { title: "All posts", link: "https://blog.example/feed" },
            { title: "Comments", link: "https://blog.example/comments/feed" },
            { title: "Podcast", link: "https://cdn.example/pod.xml" },
        ],
    })
    assert.equal(calls.length, 1)
    const picked = await preview("https://blog.example/comments/feed")
    assert.equal(picked.json().feedTitle, "Comments")
})

test("a feed at a common address is found though the page announces none", async (t) => {
    const { preview, calls } = await site(t, {
        "https://blog.example/about": page(""),
        // A site that answers every address with its homepage.
        "https://blog.example/feed": page(""),
        "https://blog.example/rss.xml": feed("Quiet blog"),
        "https://blog.example/feed.xml": feed("Never asked for"),
    })
    const found = await preview("https://blog.example/about")
    assert.equal(found.json().rssLink, "https://blog.example/rss.xml")
    assert.ok(!calls.includes("https://blog.example/feed.xml"))
})

test("a page without a feed says so, every time it is asked", async (t) => {
    const { preview } = await site(t, { "https://blog.example/": page("") })
    for (let round = 0; round < 2; round += 1) {
        const found = await preview("https://blog.example")
        assert.equal(found.statusCode, 422)
        assert.deepEqual(found.json(), { error: "no-feed-found" })
    }
})

test("addresses that are no page keep their own errors", async (t) => {
    const { preview } = await site(t, {
        "https://blog.example/data": '{"json":true}',
        "https://blog.example/broken": { status: 503 },
    })
    const errors = async (path: string) =>
        (await preview(`https://blog.example/${path}`)).json().error
    assert.equal(await errors("data"), "not-a-feed")
    assert.equal(await errors("broken"), "source-unavailable")
    assert.equal(await errors("missing"), "source-removed")
})

test("a page that announces a YouTube channel leads to the channel's Source", async (t) => {
    const channel =
        "https://www.youtube.com/feeds/videos.xml?channel_id=UCQXaIyeRqHjK9EK41b8J3yQ"
    const { preview } = await site(t, {
        "https://blog.example/": page(alternate(channel)),
        [channel]:
            '<feed xmlns="http://www.w3.org/2005/Atom"><title>Brett</title></feed>',
    })
    const found = await preview("https://blog.example")
    assert.equal(found.json().rssLink, channel)
    assert.equal(found.json().kind, "video")
})

test("adding a feed asks its site for each address once, also when it refuses", async (t) => {
    const { preview, calls, store } = await site(t, {
        "https://blog.example/feed": feed("Direct"),
        "https://quiet.example/": page(""),
        "https://quiet.example/feed": feed("Found"),
        "https://busy.example/feed": {
            status: 429,
            headers: { "retry-after": "3600" },
        },
    })
    const direct = await preview("https://blog.example/feed")
    assert.equal(direct.json().feedTitle, "Direct")
    const found = await preview("https://quiet.example")
    assert.equal(found.json().feedTitle, "Found")
    const refused = await preview("https://busy.example/feed")
    assert.equal(refused.json().error, "source-unavailable")
    assert.deepEqual(calls, [
        "https://blog.example/feed",
        "https://quiet.example/",
        "https://quiet.example/feed",
        "https://busy.example/feed",
    ])
    // Its wait is known, as after any refusal.
    assert.ok(await store.siteWaits.heldUntil("busy.example", new Date()))
})
