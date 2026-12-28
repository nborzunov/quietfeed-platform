/** Vimeo's API writes times on New York's clock, without saying so. */
const NEW_YORK = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "longOffset",
})

/** The moment of an API time such as `2026-10-30 13:23:23`. */
export function vimeoTime(written: string | undefined): Date | undefined {
    if (!written || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(written))
        return undefined
    const clock = written.replace(" ", "T")
    // New York is 4 or 5 hours behind: closer than any change of its clock.
    const near = new Date(`${clock}-05:00`)
    if (Number.isNaN(near.getTime())) return undefined
    const offset = NEW_YORK.formatToParts(near)
        .find((part) => part.type === "timeZoneName")
        ?.value.replace("GMT", "")
    return new Date(`${clock}${offset || "-05:00"}`)
}
