import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidRawRssLink, Source } from "../../domain/sources/source.js"
import {
    NotSubscribed,
    Subscription,
} from "../../domain/subscriptions/subscription.js"
import { User } from "../../domain/users/user.js"
import { testStorage } from "../../test/support/testStorage.js"
import { unsubscribeFromSource } from "../subscriptions/unsubscribeFromSource.js"
import { storedSourceLinks } from "./storedSourceLinks.js"

const account = "https://bsky.app/profile/did:plc:gone"
const feed = `${account}/rss`
const loaded = new Date("2026-12-23T12:00:00Z")

async function world(sources: Source[]) {
    const asked: string[] = []
    const store = await testStorage({
        sources,
        users: [
            new User({
                id: "ada",
                email: "ada@example.com",
                createdAt: loaded,
            }),
        ],
    })
    const links = storedSourceLinks(store.sources, {
        async resolve(link) {
            asked.push(link)
            throw new Error("the platform is down")
        },
    })
    return { store, links, asked }
}

test("a stored Source's link is known without asking its platform", async () => {
    const { links, asked } = await world([
        new Source({ rssLink: account, lastFetchAt: loaded }),
        new Source({ rssLink: feed, lastFetchAt: loaded }),
    ])
    assert.equal(await links.resolve(` ${account}/ `), account)
    assert.equal(await links.resolve(feed), feed)
    assert.deepEqual(asked, [])
})

test("a link that never loaded, or is not stored, is resolved again", async () => {
    const { links, asked } = await world([
        new Source({ rssLink: account, lastFetchAt: new Date(0) }),
    ])
    await assert.rejects(links.resolve(account), /platform is down/)
    await assert.rejects(links.resolve(feed), /platform is down/)
    assert.equal(asked.length, 2)
    await assert.rejects(links.resolve("not a link"), InvalidRawRssLink)
})

test("a reader can unsubscribe from an account that is gone", async () => {
    const { store, links } = await world([
        new Source({ rssLink: account, lastFetchAt: loaded }),
    ])
    await store.subscriptions.create(
        new Subscription({ userId: "ada", rssLink: account }),
    )
    const deps = { ...store, sourceLinks: links }
    await unsubscribeFromSource({ userId: "ada", rawRssLink: account }, deps)
    assert.equal(await store.subscriptions.find("ada", account), null)
    await assert.rejects(
        unsubscribeFromSource({ userId: "ada", rawRssLink: account }, deps),
        NotSubscribed,
    )
})
