import assert from "node:assert/strict"
import { test } from "node:test"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import { crawlSources } from "./crawlSources.js"
import { featuresOff } from "../../test/support/featuresOff.js"

test("a crawl stops before the next Source once its signal aborts", async () => {
    const links = ["https://a.example/feed", "https://b.example/feed"]
    const store = await testStorage({
        users: [testUser("ada")],
        sources: links.map(
            (rssLink) => new Source({ rssLink, lastFetchAt: new Date(0) }),
        ),
        subscriptions: links.map(
            (rssLink) =>
                new Subscription({
                    userId: "ada",
                    rssLink,
                    subscribedAt: new Date(0),
                }),
        ),
    })
    const shutdown = new AbortController()
    const fetched: string[] = []
    const feeds = {
        fetch: async (rssLink: string) => {
            fetched.push(rssLink)
            shutdown.abort()
            throw new Error("offline")
        },
    }

    await crawlSources(
        { ...featuresOff, ...store, feeds },
        { signal: shutdown.signal, onFeedError: () => {} },
    )

    assert.deepEqual(fetched, [links[0]])
})
