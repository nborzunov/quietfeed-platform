/**
 * Wall-clock arithmetic in an IANA time zone, using only `Intl`. Digest schedules
 * are local times ("weekdays at 12:00 in Ljubljana"), so they must survive DST.
 */

/** A calendar date; `month` is 1–12. */
export type LocalDate = { year: number; month: number; day: number }

export type LocalDateTime = LocalDate & { hour: number; minute: number }

type WallClock = LocalDateTime & { second: number }

const DAY_MS = 24 * 60 * 60 * 1000

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timeZone: string): Intl.DateTimeFormat {
    let cached = formatters.get(timeZone)
    if (!cached) {
        cached = new Intl.DateTimeFormat("en-US", {
            timeZone,
            hourCycle: "h23",
            year: "numeric",
            month: "numeric",
            day: "numeric",
            hour: "numeric",
            minute: "numeric",
            second: "numeric",
        })
        formatters.set(timeZone, cached)
    }
    return cached
}

function wallClock(instantMs: number, timeZone: string): WallClock {
    const parts: Record<string, number> = {}
    for (const part of formatter(timeZone).formatToParts(instantMs)) {
        if (part.type !== "literal") parts[part.type] = Number(part.value)
    }
    return {
        year: parts.year!,
        month: parts.month!,
        day: parts.day!,
        hour: parts.hour! % 24,
        minute: parts.minute!,
        second: parts.second!,
    }
}

/** The zone's UTC offset at an instant, in milliseconds (east positive). */
function offsetMs(instantMs: number, timeZone: string): number {
    const wall = wallClock(instantMs, timeZone)
    const wholeSecond = instantMs - (((instantMs % 1000) + 1000) % 1000)
    return (
        Date.UTC(
            wall.year,
            wall.month - 1,
            wall.day,
            wall.hour,
            wall.minute,
            wall.second,
        ) - wholeSecond
    )
}

/** The calendar date an instant falls on in the zone. */
export function localDateOf(instant: Date, timeZone: string): LocalDate {
    const wall = wallClock(instant.getTime(), timeZone)
    return { year: wall.year, month: wall.month, day: wall.day }
}

export function addDays(date: LocalDate, days: number): LocalDate {
    const shifted = new Date(
        Date.UTC(date.year, date.month - 1, date.day + days),
    )
    return {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth() + 1,
        day: shifted.getUTCDate(),
    }
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: LocalDate): number {
    const day = new Date(
        Date.UTC(date.year, date.month - 1, date.day),
    ).getUTCDay()
    return day === 0 ? 7 : day
}

/**
 * The instant a local date and time happens in the zone. A time repeated by a
 * backward DST change resolves to its first occurrence; a time skipped by a
 * forward change moves forward by the gap (02:30 on a 02:00→03:00 day is 03:30).
 */
export function instantOf(local: LocalDateTime, timeZone: string): Date {
    const naive = Date.UTC(
        local.year,
        local.month - 1,
        local.day,
        local.hour,
        local.minute,
    )
    // At most one offset change falls within a day of any local time.
    const before = offsetMs(naive - DAY_MS, timeZone)
    const after = offsetMs(naive + DAY_MS, timeZone)
    const matches = [naive - before, naive - after]
        .filter((candidate) => {
            const wall = wallClock(candidate, timeZone)
            return (
                wall.year === local.year &&
                wall.month === local.month &&
                wall.day === local.day &&
                wall.hour === local.hour &&
                wall.minute === local.minute
            )
        })
        .sort((left, right) => left - right)
    return new Date(matches[0] ?? naive - before)
}
