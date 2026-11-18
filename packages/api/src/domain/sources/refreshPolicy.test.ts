import { test } from "node:test"
import assert from "node:assert/strict"
import { RefreshPolicy } from "./refreshPolicy.js"
test("empty automatic results back off to twelve hours; manual empty preserves due time", () => {
    let policy = new RefreshPolicy()
    const now = new Date("2026-11-18T12:00:00Z")
    for (const minutes of [30, 60, 120, 240, 480, 720, 720]) {
        policy = policy.succeeded(now, false, "automatic")
        assert.equal(policy.state.dueAt, now.getTime() + minutes * 60000)
    }
    const manual = policy.attempt(now, "manual").succeeded(now, false, "manual")
    assert.equal(manual.state.dueAt, policy.state.dueAt)
    assert.equal(
        manual.canAttempt(new Date(now.getTime() + 299999), "manual"),
        false,
    )
    assert.equal(
        manual.canAttempt(new Date(now.getTime() + 300000), "manual"),
        true,
    )
    assert.equal(
        manual.succeeded(now, true, "manual").state.dueAt,
        now.getTime() + 900000,
    )
})
test("manual empty after eight does not consume the pending daily reset", () => {
    const now = new Date(2026, 10, 18, 8, 1)
    const yesterday = new Date(2026, 10, 17, 8).toISOString()
    const capped = new RefreshPolicy({
        resetDay: yesterday,
        emptyCount: 6,
        dueAt: +now + 3600000,
    })
    const manual = capped.attempt(now, "manual").succeeded(now, false, "manual")
    assert.equal(manual.state.resetDay, yesterday)
    assert.equal(manual.state.dueAt, capped.state.dueAt)
    const reset = manual.dailyReset(now, 0)
    assert.equal(reset.state.emptyCount, 0)
    assert.equal(reset.canAttempt(now, "automatic"), true)
})
