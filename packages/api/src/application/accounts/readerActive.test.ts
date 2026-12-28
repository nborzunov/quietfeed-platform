import assert from "node:assert/strict"
import { test } from "node:test"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { testStorage } from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import { readerActive } from "./readerActive.js"

const now = new Date("2026-12-28T12:00:00Z")
const HOUR = 3_600_000

test("opening the app makes the reader's own Sources due when they were not checked for an hour", async () => {
    const checked = (name: string, hoursAgo: number) =>
        new Source({
            rssLink: `https://${name}.example/feed`,
            lastFetchAt: new Date(1),
            refreshState: {
                attemptAt: now.getTime() - hoursAgo * HOUR,
                dueAt: now.getTime() + 6 * HOUR,
            },
        })
    const [quiet, fresh, theirs] = [
        checked("quiet", 6),
        checked("fresh", 0.5),
        checked("theirs", 6),
    ] as [Source, Source, Source]
    const store = await testStorage({
        users: [testUser("ada"), testUser("grace")],
        sources: [quiet, fresh, theirs],
        subscriptions: [
            new Subscription({ userId: "ada", rssLink: quiet.rssLink }),
            new Subscription({ userId: "ada", rssLink: fresh.rssLink }),
            new Subscription({ userId: "grace", rssLink: theirs.rssLink }),
        ],
    })
    await readerActive("ada", now, store)
    const due = await store.sources.listDue(now, {
        limit: 10,
        perSite: 10,
        exceptSites: [],
    })
    assert.deepEqual(
        due.map((row) => row.rssLink),
        [quiet.rssLink],
    )
})
