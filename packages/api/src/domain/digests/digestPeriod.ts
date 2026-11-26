import type {
    DigestSchedule,
    NotificationSettings,
} from "../notifications/notificationSettings.js"
import { addDays, instantOf, isoWeekday, localDateOf } from "./zonedTime.js"

/**
 * How long after a delivery time the Digest is built. A Post's `discovered_at` is
 * its crawl transaction's start, so a crawl that began just before the delivery
 * time may commit just after it; waiting lets it commit before the period is read.
 * Without the wait such a Post would fall before the next period's start and never
 * appear in any Digest.
 */
export const DIGEST_SETTLE_MS = 2 * 60 * 1000

/** A Digest period: `start` inclusive, `end` exclusive. */
export type DigestPeriod = { start: Date; end: Date }

function scheduledAt(
    schedule: DigestSchedule,
    timeZone: string,
    date: ReturnType<typeof localDateOf>,
): Date {
    return instantOf(
        {
            ...date,
            hour: Math.floor(schedule.minuteOfDay / 60),
            minute: schedule.minuteOfDay % 60,
        },
        timeZone,
    )
}

/**
 * The latest delivery time at or before `at`: daily at the schedule's local time,
 * or weekly on its ISO weekday at that time.
 */
export function latestDeliveryAt(
    schedule: DigestSchedule,
    timeZone: string,
    at: Date,
): Date {
    const today = localDateOf(at, timeZone)
    // A week back always reaches the weekday's previous delivery.
    for (let back = 0; back <= 8; back++) {
        const date = addDays(today, -back)
        if (
            schedule.frequency === "weekly" &&
            isoWeekday(date) !== schedule.weekday
        )
            continue
        const delivery = scheduledAt(schedule, timeZone, date)
        if (delivery.getTime() <= at.getTime()) return delivery
    }
    throw new Error("No delivery time within a week")
}

/**
 * Where a user's first Digest starts: the previous full local day (daily) or week
 * (weekly) before its delivery time, so 23 or 25 hours across a DST change.
 */
export function firstPeriodStart(
    schedule: DigestSchedule,
    timeZone: string,
    deliveryAt: Date,
): Date {
    const days = schedule.frequency === "weekly" ? 7 : 1
    return scheduledAt(
        schedule,
        timeZone,
        addDays(localDateOf(deliveryAt, timeZone), -days),
    )
}

/**
 * The period a Digest is due for now, or null when none is due.
 *
 * A Digest is due once the latest delivery time (plus the settle delay) has passed
 * and no Digest covers it yet. It starts where the previous Digest ended, so a
 * schedule or time zone change, a disabled stretch or an outage never drops a
 * Post: the next Digest covers the whole gap. The first Digest covers the
 * previous full day or week.
 */
export function duePeriod(input: {
    settings: NotificationSettings
    latest: { periodEnd: Date } | null
    now: Date
}): DigestPeriod | null {
    const { settings, latest } = input
    const schedule = settings.digest
    if (!schedule.enabled) return null
    const timeZone = settings.effectiveTimezone
    const end = latestDeliveryAt(
        schedule,
        timeZone,
        new Date(input.now.getTime() - DIGEST_SETTLE_MS),
    )
    const start = latest
        ? latest.periodEnd
        : firstPeriodStart(schedule, timeZone, end)
    if (start.getTime() >= end.getTime()) return null
    return { start, end }
}
