import assert from "node:assert/strict"
import { test } from "node:test"
import { checkPace, IDLE_AFTER_MS } from "./audience.js"

const now = new Date("2026-12-28T12:00:00Z")
const ago = (ms: number) => new Date(now.getTime() - ms)

test("twenty active subscribers make a Source popular", () => {
    const lastActiveAt = ago(1000)
    const pace = (subscribers: number) =>
        checkPace({ subscribers, lastActiveAt, notified: false }, now)
    assert.equal(pace(19), "regular")
    assert.equal(pace(20), "popular")
})

test("a Source is idle after a month in which none of its subscribers came", () => {
    const pace = (ms: number, notified = false) =>
        checkPace({ subscribers: 50, lastActiveAt: ago(ms), notified }, now)
    assert.equal(pace(IDLE_AFTER_MS - 1), "popular")
    assert.equal(pace(IDLE_AFTER_MS), "idle")
    // Someone who only reads the emails or pushes still wants them on time.
    assert.equal(pace(IDLE_AFTER_MS, true), "popular")
})
