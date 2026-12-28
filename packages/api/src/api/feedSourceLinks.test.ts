import assert from "node:assert/strict"
import { test } from "node:test"
import { storedSourceLinks } from "../application/sources/storedSourceLinks.js"
import { PrivateProfile, Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { featuresOff } from "../test/support/featuresOff.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { feedRoutes, type FeedDeps } from "./feed.js"

const account = "https://bsky.app/profile/did:plc:hidden"

test("an account that hid itself can be read and left, but not newly followed", async (t) => {
    const repositories = await testStorage({
        users: [testUser("follower"), testUser("newcomer")],
        sources: [new Source({ rssLink: account, lastFetchAt: new Date() })],
        subscriptions: [
            new Subscription({ userId: "follower", rssLink: account }),
        ],
    })
    const sourceLinks = {
        async resolve(): Promise<string> {
            throw new PrivateProfile()
        },
    }
    const deps: FeedDeps = {
        ...featuresOff,
        ...repositories,
        now: () => new Date(),
        sourceLinks,
        followedLinks: storedSourceLinks(repositories.sources, sourceLinks),
        feeds: {
            async fetch() {
                throw new Error("Nothing is fetched")
            },
        },
    }
    const app = await createRouteTestApp(
        t,
        feedRoutes(deps, async (token) => token),
    )
    const as = (userId: string) => ({ cookie: `session=${userId}` })

    for (const url of ["/feed/preview", "/feed"]) {
        const refused = await app.inject({
            method: "POST",
            url,
            headers: as("newcomer"),
            payload: { userId: "newcomer", rawRssLink: account },
        })
        assert.equal(refused.json().error, "profile-private", url)
    }
    const listed = await app.inject({
        method: "GET",
        url: "/feed/posts",
        headers: as("follower"),
        query: { userId: "follower", list: "subscription", rssLink: account },
    })
    assert.equal(listed.statusCode, 200)
    const left = await app.inject({
        method: "DELETE",
        url: "/feed",
        headers: as("follower"),
        query: { userId: "follower", rawRssLink: account },
    })
    assert.equal(left.statusCode, 200)
})
