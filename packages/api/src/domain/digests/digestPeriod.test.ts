import assert from "node:assert/strict"
import { test } from "node:test"
import {
    DigestSchedule,
    NotificationSettings,
    type DigestScheduleChange,
} from "../notifications/notificationSettings.js"
import {
    DIGEST_SETTLE_MS,
    duePeriod,
    firstPeriodStart,
    latestDeliveryAt,
} from "./digestPeriod.js"

const at = (iso: string) => new Date(iso)
const minutes = (count: number) => count * 60_000

function schedule(change: DigestScheduleChange = {}): DigestSchedule {
    return DigestSchedule.defaults().with({ enabled: true, ...change })
}

function settings(
    timezone: string | null,
    change: DigestScheduleChange = {},
): NotificationSettings {
    return NotificationSettings.defaults("u")
        .changeDigest({ enabled: true, ...change })
        .changeTimezone(timezone ?? "UTC")
}

test("daily: the latest delivery time at or before now, in the user's zone", () => {
    const daily = schedule({ time: "12:00" })
    assert.deepEqual(
        latestDeliveryAt(daily, "UTC", at("2026-11-23T12:30:00Z")),
        at("2026-11-23T12:00:00Z"),
    )
    assert.deepEqual(
        latestDeliveryAt(daily, "UTC", at("2026-11-23T11:59:00Z")),
        at("2026-11-22T12:00:00Z"),
    )
    // Ljubljana is UTC+1 in winter.
    assert.deepEqual(
        latestDeliveryAt(daily, "Europe/Ljubljana", at("2026-11-23T11:30:00Z")),
        at("2026-11-23T11:00:00Z"),
    )
    // Exactly at the delivery time counts as due.
    assert.deepEqual(
        latestDeliveryAt(daily, "UTC", at("2026-11-23T12:00:00Z")),
        at("2026-11-23T12:00:00Z"),
    )
})

test("a time skipped by the spring DST change moves forward by the gap", () => {
    // 2027-03-28 in Ljubljana: 02:00 CET jumps to 03:00 CEST, so 02:30 does not exist.
    assert.deepEqual(
        latestDeliveryAt(
            schedule({ time: "02:30" }),
            "Europe/Ljubljana",
            at("2027-03-28T05:00:00Z"),
        ),
        at("2027-03-28T01:30:00Z"),
    )
    // 2027-03-14 in New York: 02:00 EST jumps to 03:00 EDT.
    assert.deepEqual(
        latestDeliveryAt(
            schedule({ time: "02:30" }),
            "America/New_York",
            at("2027-03-14T12:00:00Z"),
        ),
        at("2027-03-14T07:30:00Z"),
    )
})

test("a time repeated by the autumn DST change uses its first occurrence", () => {
    // 2026-11-01 in New York: 01:30 happens in EDT (05:30Z), then again in EST (06:30Z).
    const half = schedule({ time: "01:30" })
    assert.deepEqual(
        latestDeliveryAt(half, "America/New_York", at("2026-11-01T06:45:00Z")),
        at("2026-11-01T05:30:00Z"),
    )
    // Between the two occurrences the first one is already the latest.
    assert.deepEqual(
        latestDeliveryAt(half, "America/New_York", at("2026-11-01T06:00:00Z")),
        at("2026-11-01T05:30:00Z"),
    )
})

test("the first period is the previous full local day, 23 or 25 hours across DST", () => {
    const noon = schedule({ time: "12:00" })
    // Spring forward in Ljubljana: the day before 12:00 CEST is 12:00 CET, 23 hours earlier.
    const spring = at("2027-03-28T10:00:00Z")
    assert.deepEqual(
        firstPeriodStart(noon, "Europe/Ljubljana", spring),
        at("2027-03-27T11:00:00Z"),
    )
    // Fall back in New York: 12:00 EDT to 12:00 EST is 25 hours.
    const fall = at("2026-11-01T17:00:00Z")
    assert.deepEqual(
        firstPeriodStart(noon, "America/New_York", fall),
        at("2026-10-31T16:00:00Z"),
    )
    assert.deepEqual(
        firstPeriodStart(noon, "Europe/Ljubljana", at("2026-11-23T11:00:00Z")),
        at("2026-11-22T11:00:00Z"),
    )
})

test("weekly: delivered on the chosen weekday; the first period is the previous full week", () => {
    const friday = schedule({ frequency: "weekly", weekday: 5, time: "12:00" })
    const zone = "America/New_York"
    // Monday 2026-11-23 → the previous Friday, 2026-11-20 12:00 EST.
    assert.deepEqual(
        latestDeliveryAt(friday, zone, at("2026-11-23T15:00:00Z")),
        at("2026-11-20T17:00:00Z"),
    )
    // Friday 11:59 local is still before this week's delivery.
    assert.deepEqual(
        latestDeliveryAt(friday, zone, at("2026-11-27T16:59:00Z")),
        at("2026-11-20T17:00:00Z"),
    )
    assert.deepEqual(
        latestDeliveryAt(friday, zone, at("2026-11-27T17:00:00Z")),
        at("2026-11-27T17:00:00Z"),
    )
    // A week that spans the autumn change is 7 days and 1 hour long.
    assert.deepEqual(
        firstPeriodStart(friday, zone, at("2026-11-06T17:00:00Z")),
        at("2026-10-30T16:00:00Z"),
    )
    // Sunday (7) in Ljubljana.
    const sunday = schedule({ frequency: "weekly", weekday: 7, time: "08:00" })
    assert.deepEqual(
        latestDeliveryAt(
            sunday,
            "Europe/Ljubljana",
            at("2026-11-23T12:00:00Z"),
        ),
        at("2026-11-22T07:00:00Z"),
    )
})

test("due period: first Digest, after the settle delay", () => {
    const user = settings("Europe/Ljubljana", { time: "12:00" })
    // 12:00 CET is 11:00Z; Posts committed just before then need time to settle.
    assert.equal(
        duePeriod({
            settings: user,
            latest: null,
            now: at("2026-11-23T11:01:00Z"),
        })?.end.toISOString(),
        "2026-11-22T11:00:00.000Z",
    )
    assert.deepEqual(
        duePeriod({
            settings: user,
            latest: null,
            now: new Date(
                Date.parse("2026-11-23T11:00:00Z") + DIGEST_SETTLE_MS,
            ),
        }),
        { start: at("2026-11-22T11:00:00Z"), end: at("2026-11-23T11:00:00Z") },
    )
})

test("due period: starts where the previous Digest ended and is idempotent", () => {
    const user = settings("UTC", { time: "12:00" })
    const now = at("2026-11-23T12:05:00Z")
    assert.equal(
        duePeriod({
            settings: user,
            latest: { periodEnd: at("2026-11-23T12:00:00Z") },
            now,
        }),
        null,
    )
    assert.deepEqual(
        duePeriod({
            settings: user,
            latest: { periodEnd: at("2026-11-22T12:00:00Z") },
            now,
        }),
        { start: at("2026-11-22T12:00:00Z"), end: at("2026-11-23T12:00:00Z") },
    )
})

test("due period: an outage catches up with one Digest covering every missed day", () => {
    const user = settings("UTC", { time: "12:00" })
    assert.deepEqual(
        duePeriod({
            settings: user,
            latest: { periodEnd: at("2026-11-19T12:00:00Z") },
            now: at("2026-11-23T18:00:00Z"),
        }),
        { start: at("2026-11-19T12:00:00Z"), end: at("2026-11-23T12:00:00Z") },
    )
})

test("due period: schedule changes never drop Posts", () => {
    // Daily at 12:00 delivered today; moved to 08:00 → tomorrow 08:00 covers 12:00 → 08:00.
    const earlier = settings("UTC", { time: "08:00" })
    const delivered = { periodEnd: at("2026-11-23T12:00:00Z") }
    assert.equal(
        duePeriod({
            settings: earlier,
            latest: delivered,
            now: at("2026-11-23T20:00:00Z"),
        }),
        null,
    )
    assert.deepEqual(
        duePeriod({
            settings: earlier,
            latest: delivered,
            now: new Date(at("2026-11-24T08:00:00Z").getTime() + minutes(5)),
        }),
        { start: at("2026-11-23T12:00:00Z"), end: at("2026-11-24T08:00:00Z") },
    )
    // Daily → weekly on Friday: the weekly Digest starts at the last daily one.
    const weekly = settings("UTC", {
        frequency: "weekly",
        weekday: 5,
        time: "12:00",
    })
    assert.deepEqual(
        duePeriod({
            settings: weekly,
            latest: delivered,
            now: at("2026-11-27T12:05:00Z"),
        }),
        { start: at("2026-11-23T12:00:00Z"), end: at("2026-11-27T12:00:00Z") },
    )
    // A time zone change works the same way.
    const tokyo = settings("Asia/Tokyo", { time: "12:00" })
    assert.deepEqual(
        duePeriod({
            settings: tokyo,
            latest: delivered,
            now: at("2026-11-24T03:05:00Z"),
        }),
        { start: at("2026-11-23T12:00:00Z"), end: at("2026-11-24T03:00:00Z") },
    )
})

test("due period: nothing while Digests are off; UTC until a time zone is saved", () => {
    const off = NotificationSettings.defaults("u")
    assert.equal(
        duePeriod({
            settings: off,
            latest: null,
            now: at("2026-11-23T13:00:00Z"),
        }),
        null,
    )
    const noZone = NotificationSettings.defaults("u").changeDigest({
        enabled: true,
    })
    assert.deepEqual(
        duePeriod({
            settings: noZone,
            latest: null,
            now: at("2026-11-23T13:00:00Z"),
        }),
        { start: at("2026-11-22T12:00:00Z"), end: at("2026-11-23T12:00:00Z") },
    )
})
