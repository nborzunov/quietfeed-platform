/** Longer than any real Post; a feed that says more is wrong. */
const LONGEST_SECONDS = 100 * 60 * 60

/** A length as it is stored, in whole seconds; undefined when it says nothing. */
export function lengthInSeconds(seconds: number): number | undefined {
    const whole = Math.round(seconds)
    return whole > 0 && whole <= LONGEST_SECONDS ? whole : undefined
}

/** The seconds in a podcast feed's `itunes:duration`: `HH:MM:SS`, `MM:SS` or seconds. */
export function podcastLength(text: string): number | undefined {
    const trimmed = text.trim()
    if (!/^\d{1,6}(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(trimmed)) return undefined
    return lengthInSeconds(
        trimmed
            .split(":")
            .reduce((total, part) => total * 60 + Number(part), 0),
    )
}
