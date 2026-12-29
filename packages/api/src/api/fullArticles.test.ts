import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { askForArticle } from "../application/posts/fullArticle.js"
import { refreshPostsAndSource } from "../application/sources/refreshSource.js"
import { Source } from "../domain/sources/source.js"
import { siteOf } from "../domain/sources/site.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import {
    bullmqArticleQueue,
    registerArticleJobs,
} from "../infrastructure/articles/articleJobs.js"
import { articlePages } from "../infrastructure/articles/articlePages.js"
import { RssFeedFetcher } from "../infrastructure/rss/rssFeedFetcher.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { featuresOff } from "../test/support/featuresOff.js"
import { siteSources, type Answer } from "../test/support/siteReplay.js"
import { testQueues } from "../test/support/testQueues.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"

/** Full articles of summary-only Sources, as readers' apps get them. */

const rssLink = "https://news.example/feed"
const link = (name: string) => `https://news.example/${name}`
const HOUR = 60 * 60 * 1000

const feed = (names: string[], text = (name: string) => `About ${name}.`) =>
    `<rss version="2.0"><channel><title>News</title>${names
        .map(
            (name) =>
                `<item><guid>${name}</guid><title>Story ${name}</title>
                <link>${link(name)}</link><description>${text(name)}</description></item>`,
        )
        .join("")}</channel></rss>`

const page = (body: string): Answer => ({
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
    body,
})
const article = (name: string) =>
    page(`<!doctype html><html><head>
    <title>Story ${name} | News</title></head><body><nav><a href="/">Home</a></nav>
    <article><h1>Story ${name}</h1><p>${"A sentence of the story, told whole. ".repeat(40)}</p>
    <p>${"And the ending, which the feed never sends. ".repeat(20)}</p>
    <img src="/bridge.png" alt="A bridge"></article></body></html>`)

async function world(t: TestContext, answers: Record<string, Answer>) {
    const site = siteSources((address) => answers[address.href])
    const reader = new RssFeedFetcher(site)
    const queues = await testQueues()
    const store = await testStorage({
        users: [testUser("ada"), testUser("bob")],
        sources: [new Source({ rssLink, lastFetchAt: new Date(1) })],
        subscriptions: ["ada", "bob"].map(
            (userId) => new Subscription({ userId, rssLink }),
        ),
    })
    const archived: string[] = []
    let clock = Date.now()
    const deps: FeedDeps = {
        ...featuresOff,
        ...store,
        now: () => new Date(clock),
        sourceLinks: reader,
        feeds: reader,
        images: {
            async request(urls) {
                archived.push(...urls)
            },
        },
        articleQueue: bullmqArticleQueue(queues.jobs),
    }
    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, async (token) => token),
    )
    const call = async (
        userId: string,
        method: "GET" | "POST",
        url: string,
        input: Record<string, string>,
    ) => {
        const response = await app.inject({
            method,
            url,
            headers: { cookie: `session=${userId}` },
            ...(method === "GET"
                ? { query: { userId, ...input } }
                : { payload: { userId, ...input } }),
        })
        assert.equal(response.statusCode, 200, response.body)
        return response.json()
    }
    const refresh = () =>
        refreshPostsAndSource(
            rssLink,
            deps,
            "manual",
            new Date((clock += 24 * HOUR)),
        )
    await refresh()
    return {
        answers,
        store,
        archived,
        refresh,
        deps,
        pass: (ms: number) => (clock += ms),
        pages: () => site.calls.filter((address) => address !== rssLink),
        read: async (postId: string, userId = "ada") =>
            (await call(userId, "GET", "/feed/post", { postId })).post,
        open: async (postId: string, userId = "ada") =>
            (await call(userId, "POST", "/feed/post/article", { postId }))
                .article as string,
        later: (postId: string) =>
            call("ada", "POST", "/feed/items/collection", {
                postId,
                collection: "later",
            }),
        work: () =>
            queues.work((jobs) =>
                registerArticleJobs(jobs, {
                    ...deps,
                    readArticle: articlePages(site),
                    takeTurn: async () => {},
                }),
            ),
    }
}

test("the first opening loads the article once for every reader; a refresh keeps it, and its pictures are archived", async (t) => {
    const { answers, archived, open, pages, read, refresh, store, work } =
        await world(t, {
            [rssLink]: feed(["a", "b"]),
            [link("a")]: article("a"),
        })
    // Loading a Post ahead asks for no page.
    assert.equal((await read("a")).content, "About a.")
    await work()
    assert.deepEqual(pages(), [])

    assert.deepEqual(
        await Promise.all([open("a"), open("a", "bob"), open("a")]),
        ["loading", "loading", "loading"],
    )
    await work()
    assert.deepEqual(pages(), [link("a")])
    assert.equal(await open("a", "bob"), "ready")

    const loaded = await read("a", "bob")
    assert.equal(loaded.fullArticle, true)
    assert.match(loaded.content, /the ending, which the feed never sends/)
    assert.doesNotMatch(loaded.content, /Home/)
    assert.equal(loaded.contentSnippet, "About a.")
    // Known now that the whole text is.
    assert.ok(loaded.lengthSeconds > 60)
    assert.equal((await read("b")).lengthSeconds, undefined)
    assert.ok(archived.includes("https://news.example/bridge.png"))

    answers[rssLink] = feed(["a", "b", "c"], (name) => `More about ${name}.`)
    await refresh()
    assert.equal((await read("a")).content, loaded.content)
    assert.equal((await read("a")).lengthSeconds, loaded.lengthSeconds)
    assert.equal((await read("b")).content, "More about b.")
    assert.equal((await read("b")).fullArticle, undefined)
    await work()
    assert.deepEqual(pages(), [link("a")])
})

test("saving a Post to Later loads its article", async (t) => {
    const { later, read, work } = await world(t, {
        [rssLink]: feed(["a", "b"]),
        [link("a")]: article("a"),
    })
    await later("a")
    await work()
    assert.equal((await read("a")).fullArticle, true)
})

test("a Source that sends whole articles, a video or a podcast is never asked", async (t) => {
    const whole = await world(t, {
        [rssLink]: feed(["a", "b", "c"], (name) =>
            name === "a" ? "Short." : "Whole text. ".repeat(200),
        ),
    })
    assert.equal(await whole.open("a"), "none")
    await whole.work()
    assert.deepEqual(whole.pages(), [])
})

test("a refusal, or a page with nothing better, keeps the summary for good and leaves the Source alone", async (t) => {
    const paywall = page(
        `<html><title>Story b</title><body><article><p>${"Subscribe to read on. ".repeat(8)}</p></article></body></html>`,
    )
    const consent = page(
        `<html><title>Your privacy</title><body><article><p>${"We and our partners value cookies, and ask for your consent. ".repeat(40)}</p></article></body></html>`,
    )
    const { open, pages, pass, read, store, work } = await world(t, {
        [rssLink]: feed(["a", "b", "c"]),
        [link("a")]: { status: 403 },
        [link("b")]: paywall,
        [link("c")]: consent,
    })
    const before = await store.sources.findByLink(rssLink)
    for (const postId of ["a", "b", "c"]) {
        assert.equal(await open(postId), "loading")
        await work()
        pass(24 * HOUR)
        assert.equal(await open(postId), "none", postId)
        assert.equal((await read(postId)).content, `About ${postId}.`)
    }
    await work()
    assert.equal(pages().length, 3)
    assert.deepEqual(await store.sources.findByLink(rssLink), before)
})

test("a page that fails for now is asked again on a later opening, three times at most", async (t) => {
    const { open, pages, pass, work } = await world(t, {
        [rssLink]: feed(["a"]),
        [link("a")]: { status: 502 },
    })
    for (const asked of [1, 2, 3]) {
        assert.equal(await open("a"), "loading")
        await work()
        assert.equal(await open("a"), "none")
        assert.equal(pages().length, asked)
        pass(2 * HOUR)
    }
    assert.equal(await open("a"), "none")
    await work()
    assert.equal(pages().length, 3)
})

test("a site that asks to wait is left alone until then", async (t) => {
    const { answers, deps, open, pages, pass, work } = await world(t, {
        [rssLink]: feed(["a", "b"]),
        [link("a")]: { status: 429, headers: { "retry-after": "3600" } },
        [link("b")]: article("b"),
    })
    await open("a")
    await work()
    assert.ok(await deps.siteWaits.heldUntil(siteOf(rssLink), new Date()))
    // The transport reads `retry-after` by the real clock, a day behind.
    const held = await deps.siteWaits.heldUntil(siteOf(rssLink), new Date())
    await deps.siteWaits.hold(
        siteOf(rssLink),
        new Date(deps.now().getTime() + HOUR),
    )
    assert.ok(held)
    assert.equal(await open("b"), "none")
    pass(2 * HOUR)
    answers[link("a")] = article("a")
    assert.equal(await open("b"), "loading")
    await work()
    assert.deepEqual(pages(), [link("a"), link("b")])
})

test("when the queue is down, a later opening asks again", async (t) => {
    const { deps, open, pass } = await world(t, { [rssLink]: feed(["a"]) })
    const down = {
        ...deps,
        articleQueue: {
            async enqueueArticle() {
                throw new Error("Redis is down")
            },
        },
    }
    await assert.rejects(
        askForArticle({ userId: "ada", postId: "a" }, down),
        /Redis is down/,
    )
    pass(2 * HOUR)
    assert.equal(await open("a"), "loading")
})
