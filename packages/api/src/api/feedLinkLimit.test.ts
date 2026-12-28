import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { storedSourceLinks } from "../application/sources/storedSourceLinks.js"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { featuresOff } from "../test/support/featuresOff.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"

const followed = "https://followed.example/feed"

async function world(t: TestContext) {
    const store = await testStorage({
        users: [testUser("ada")],
        sources: [new Source({ rssLink: followed, lastFetchAt: new Date() })],
        subscriptions: [new Subscription({ userId: "ada", rssLink: followed })],
    })
    let asked = 0
    const sourceLinks = {
        async resolve(link: string) {
            asked += 1
            return link
        },
    }
    const deps: FeedDeps = {
        ...featuresOff,
        ...store,
        now: () => new Date(),
        sourceLinks,
        followedLinks: storedSourceLinks(store.sources, sourceLinks),
        feeds: { fetch: () => assert.fail("nothing is fetched") },
    }
    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, async (token) => token),
    )
    const send = (
        method: "GET" | "POST" | "DELETE",
        url: string,
        input: Record<string, string>,
    ) =>
        app.inject({
            method,
            url,
            headers: { cookie: "session=ada" },
            ...(method === "POST"
                ? { payload: { userId: "ada", ...input } }
                : { query: { userId: "ada", ...input } }),
        })
    return { app, send, asked: () => asked }
}

test("links that must be asked for outside share the preview limit, whatever the route", async (t) => {
    const { send, asked } = await world(t)
    const list = (rssLink: string) =>
        send("GET", "/feed/posts", { list: "subscription", rssLink })
    for (let n = 0; n < 50; n += 1) await list(`https://unknown.example/${n}`)
    assert.equal(asked(), 50)

    const rawRssLink = "https://unknown.example/more"
    for (const refused of [
        await list(rawRssLink),
        await send("POST", "/feed/refresh", { rawRssLink }),
        await send("DELETE", "/feed", { rawRssLink }),
    ]) {
        assert.equal(refused.statusCode, 429)
        assert.equal(refused.json().error, "rate-limited")
        assert.ok(Number(refused.headers["retry-after"]) > 0)
    }
    assert.equal(asked(), 50)
    // A followed Source is known here, so reading it has no limit.
    assert.equal((await list(followed)).statusCode, 200)
})

test("subscribing asks outside at most as often as previewing, counted apart", async (t) => {
    const { send, asked } = await world(t)
    const subscribe = () =>
        send("POST", "/feed", { rawRssLink: "https://unknown.example/feed" })
    for (let n = 0; n < 50; n += 1)
        assert.notEqual((await subscribe()).statusCode, 429)
    assert.equal((await subscribe()).statusCode, 429)
    assert.equal(asked(), 50)
})

test("a request cannot count its links for another reader", async (t) => {
    const { app, asked } = await world(t)
    const leave = (n: number) =>
        app.inject({
            method: "DELETE",
            url: "/feed",
            headers: { cookie: "session=ada" },
            query: {
                userId: "ada",
                rawRssLink: `https://unknown.example/${n}`,
            },
            payload: { userId: `reader${n}` },
        })
    for (let n = 0; n < 50; n += 1) await leave(n)
    assert.equal((await leave(50)).statusCode, 429)
    assert.equal(asked(), 50)
})
