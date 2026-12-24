import assert from "node:assert/strict"
import { test } from "node:test"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { replacing, testStorage } from "./testStorage.js"
import { testUser } from "./testUser.js"

const rssLink = "https://example.com/feed.xml"
const source = new Source({ rssLink, lastFetchAt: new Date(0) })

test("each storage starts with its own state only, and the one before it is refused", async () => {
    const first = await testStorage({ sources: [source] })
    assert.equal((await first.sources.list()).length, 1)

    const second = await testStorage()

    assert.deepEqual(await second.sources.list(), [])
    await assert.rejects(first.sources.list(), /replaced by a later/)
})

test("the given clock is the database's, until a storage without one", async () => {
    let now = new Date("2026-11-23T12:00:00.000Z")
    const moved = await testStorage({}, () => now)
    assert.deepEqual(await moved.userPosts.currentTime(), now)
    now = new Date("2026-11-24T12:00:00.000Z")
    assert.deepEqual(await moved.userPosts.currentTime(), now)
    assert.deepEqual(
        await moved.transaction(() => moved.userPosts.currentTime()),
        now,
    )

    const real = await testStorage()

    const drift = Date.now() - (await real.userPosts.currentTime()).getTime()
    assert.ok(Math.abs(drift) < 60_000, `${drift} ms from the real time`)
})

test("state PostgreSQL could not hold is refused", async () => {
    await assert.rejects(
        testStorage({
            users: [testUser("u1")],
            subscriptions: [new Subscription({ userId: "u1", rssLink })],
        }),
    )
})

test("a replaced method leaves the others working", async () => {
    const { sources } = await testStorage({ sources: [source] })
    const failing = replacing(sources, {
        list: async () => {
            throw new Error("storage is down")
        },
    })
    await assert.rejects(failing.list(), /storage is down/)
    assert.equal((await failing.findByLink(rssLink))?.rssLink, rssLink)
})
