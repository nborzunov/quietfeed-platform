import assert from "node:assert/strict"
import { test } from "node:test"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import { getTimeline } from "./getTimeline.js"

test("a Subscription names the platform that keeps only part of its history", async () => {
    const links = {
        "https://medium.com/feed/@writer": "medium",
        "https://medium.com/feed/publication": "medium",
        "http://medium.com/feed/@writer": "medium",
        "https://www.medium.com/feed/@writer": "medium",
        "https://writer.medium.com/feed": "medium",
        "https://writer.medium.com/": undefined,
        "https://notmedium.com/feed/@writer": undefined,
        "https://writer.example/feed": undefined,
        "https://api.twitch.tv/helix/users?id=12826": "twitch",
        "https://ghostly.bandcamp.com/music": undefined,
    }
    const rssLinks = Object.keys(links)
    const timeline = await getTimeline(
        { userId: "ada" },
        {
            ...featuresOff,
            ...(await testStorage({
                users: [testUser("ada")],
                sources: rssLinks.map(
                    (rssLink) =>
                        new Source({ rssLink, lastFetchAt: new Date() }),
                ),
                subscriptions: rssLinks.map(
                    (rssLink) => new Subscription({ userId: "ada", rssLink }),
                ),
            })),
        },
    )
    assert.deepEqual(
        Object.fromEntries(
            timeline.map((item) => [item.rssLink, item.partialHistory]),
        ),
        links,
    )
})
