import { test } from "node:test"
import assert from "node:assert/strict"
import {
    ANSWER_READING,
    RefreshPolicy,
    siteWaitAfter,
    SourceUnavailable,
    UNREACHABLE_AFTER_FAILURES,
} from "./refreshPolicy.js"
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

/** The policy after `count` automatic refreshes in a row failed, each when due. */
function failing(count: number, from = new Date("2026-11-18T12:00:00Z")) {
    let policy = new RefreshPolicy()
    let now = from
    for (let index = 0; index < count; index += 1) {
        assert.equal(policy.canAttempt(now, "automatic"), true)
        policy = policy
            .attempt(now, "automatic")
            .failed(now, "down", undefined, false, "automatic")
        now = new Date(policy.state.dueAt!)
    }
    return { policy, now, lasted: now.getTime() - from.getTime() }
}
test("a Source that keeps failing for about three days is left alone", () => {
    const almost = failing(UNREACHABLE_AFTER_FAILURES - 1)
    assert.equal(almost.policy.unreachable, false)
    const days = almost.lasted / (24 * 60 * 60 * 1000)
    assert.ok(days > 3 && days < 4, String(days))

    const { policy, now } = failing(UNREACHABLE_AFTER_FAILURES)
    assert.equal(policy.unreachable, true)
    const muchLater = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
    assert.equal(policy.canAttempt(muchLater, "automatic"), false)
    assert.equal(
        policy.dailyReset(muchLater, 0).canAttempt(muchLater, "automatic"),
        false,
    )
    assert.equal(policy.canAttempt(muchLater, "manual"), true)
})
test("a manual refresh that works brings an unreachable Source back; one that fails does not", () => {
    const { policy, now } = failing(UNREACHABLE_AFTER_FAILURES)
    const attempt = policy.attempt(now, "manual")
    const failed = attempt.failed(now, "down", undefined, false, "manual")
    assert.equal(failed.unreachable, true)
    const back = attempt.succeeded(now, false, "manual")
    assert.equal(back.unreachable, false)
    assert.equal(
        back.canAttempt(new Date(back.state.dueAt!), "automatic"),
        true,
    )
})
test("failed manual refreshes and previews never make a Source unreachable", () => {
    let policy = new RefreshPolicy()
    const now = new Date("2026-11-18T12:00:00Z")
    for (let index = 0; index < 50; index += 1)
        policy = policy.failed(
            now,
            "down",
            undefined,
            false,
            index % 2 ? "manual" : "preview",
        )
    assert.equal(policy.unreachable, false)
    // A Source stored before this was counted starts from nothing too.
    assert.equal(new RefreshPolicy({ failures: 500 }).unreachable, false)
})
test("a wait the platform asked for with a successful refresh outlasts the daily reset", () => {
    const now = new Date(2026, 11, 23, 7, 30)
    const retryAt = +now + 4 * 3_600_000
    const waiting = new RefreshPolicy()
        .attempt(now, "automatic")
        .succeeded(now, true, "automatic", retryAt)
        .dailyReset(new Date(2026, 11, 23, 8, 30), 0)
    assert.equal(waiting.canAttempt(new Date(retryAt - 1), "automatic"), false)
    // The next success without one ends it.
    const later = new Date(retryAt)
    const done = waiting.succeeded(later, true, "automatic")
    assert.equal(done.state.retryAt, undefined)
})

const HOUR = 3_600_000
/** The minutes between checks in a row that find nothing. */
function quietChecks(pace: "popular" | "regular" | "idle", count = 8) {
    const now = new Date(2026, 10, 18, 9)
    let policy = new RefreshPolicy().paced(pace)
    return Array.from({ length: count }, () => {
        policy = policy.succeeded(now, false, "automatic")
        return (policy.state.dueAt! - now.getTime()) / 60_000
    })
}
test("a popular Source is checked every hour at least, an idle one once a day", () => {
    assert.deepEqual(quietChecks("popular", 4), [30, 60, 60, 60])
    assert.deepEqual(quietChecks("regular").slice(-2), [720, 720])
    assert.deepEqual(quietChecks("idle", 2), [1440, 1440])
})
test("the daily reset makes a quiet Source due at its own place after eight, but not an idle one", () => {
    const evening = new Date(2026, 10, 18, 23)
    const quiet = (pace: "regular" | "idle") =>
        new RefreshPolicy({ emptyCount: 6 })
            .paced(pace)
            .succeeded(evening, false, "automatic")
    const eight = new Date(2026, 10, 19, 8).getTime()
    assert.equal(quiet("regular").nextCheckAt(5_000), eight + 5_000)
    assert.equal(quiet("idle").nextCheckAt(5_000), +evening + 24 * HOUR)
    // Due before eight anyway: the reset changes nothing.
    const soon = new RefreshPolicy().succeeded(evening, true, "automatic")
    assert.equal(soon.nextCheckAt(5_000), +evening + 15 * 60_000)
})
test("a failure's backoff and a wait outlast the daily reset; unreachable has no next check", () => {
    const evening = new Date(2026, 10, 18, 23)
    const failed = new RefreshPolicy({ failures: 9 }).failed(evening, "down")
    assert.equal(failed.nextCheckAt(), +evening + 12 * HOUR)
    const held = new RefreshPolicy()
        .succeeded(evening, true, "automatic")
        .held(new Date(+evening + 20 * HOUR))
    assert.equal(held.nextCheckAt(), +evening + 20 * HOUR)
    assert.equal(
        failing(UNREACHABLE_AFTER_FAILURES).policy.nextCheckAt(),
        undefined,
    )
    // Never checked yet: at once.
    assert.equal(new RefreshPolicy().nextCheckAt(), 0)
})
test("a reader who opens the app makes a Source due when nobody checked it for an hour", () => {
    const now = new Date(2026, 10, 18, 12)
    const checked = (hours: number) =>
        new RefreshPolicy()
            .attempt(new Date(+now - hours * HOUR), "automatic")
            .succeeded(new Date(+now - hours * HOUR), false, "automatic")
    assert.equal(checked(1).dueForReader(now), true)
    assert.equal(checked(0.9).dueForReader(now), false)
    assert.equal(checked(5).paced("popular").dueForReader(now), false)
    assert.equal(checked(5).failed(now, "down").dueForReader(now), false)
    assert.equal(
        checked(5)
            .held(new Date(+now + 1))
            .dueForReader(now),
        false,
    )
})
test("a site is left alone when it refuses us for asking too often or says when to come back", () => {
    const now = new Date(2026, 10, 18, 12)
    const until = +now + 7 * HOUR
    const wait = (status: number, retryAt?: number) =>
        siteWaitAfter(
            new SourceUnavailable("no", retryAt, false, status),
            now,
        )?.getTime()
    assert.equal(wait(429, until), until)
    assert.equal(wait(429), +now + 5 * 60_000)
    assert.equal(wait(503, until), until)
    assert.equal(wait(503), undefined)
    // About this Source only.
    assert.equal(wait(404, until), undefined)
    assert.equal(siteWaitAfter(new Error("429"), now), undefined)
})

test("a stored failure holds no NUL, which PostgreSQL cannot read back as JSON", () => {
    const failed = new RefreshPolicy().failed(new Date(), "bad \0 text")
    assert.equal(failed.state.error, "bad  text")
})

test("an answer read before the app learned to read more of it is asked for whole", () => {
    const now = new Date()
    const validators = [{ url: "https://a.example/feed", etag: '"1"' }]
    const asks = (reading?: number) =>
        new RefreshPolicy()
            .answered({
                fingerprint: "",
                readAt: now.getTime(),
                validators,
                ...(reading === undefined ? {} : { reading }),
            })
            .validators(now)
    assert.deepEqual(asks(ANSWER_READING), validators)
    assert.deepEqual(asks(ANSWER_READING - 1), [])
    assert.deepEqual(asks(), [])
})
