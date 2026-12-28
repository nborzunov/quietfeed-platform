/** How often a Source is checked while nothing new comes (`RefreshPolicy`). */
export type CheckPace = "popular" | "regular" | "idle"

/** From this many active subscribers on, a Source is popular (owner decision, #134). */
export const POPULAR_FROM_SUBSCRIBERS = 20

/** After this long without a subscriber using the app, a Source is idle. */
export const IDLE_AFTER_MS = 30 * 24 * 60 * 60 * 1000

/** Who follows a Source now. */
export type Audience = {
    subscribers: number
    /** When one of them last used the app. */
    lastActiveAt?: Date
    /** Someone gets its new Posts by email or push, each or in a Digest, and may never open the app. */
    notified: boolean
}

export function checkPace(audience: Audience, now: Date): CheckPace {
    const { subscribers, lastActiveAt, notified } = audience
    const active =
        notified ||
        (lastActiveAt !== undefined &&
            now.getTime() - lastActiveAt.getTime() < IDLE_AFTER_MS)
    // Nobody follows it yet: a preview, whose reader may subscribe next.
    if (subscribers > 0 && !active) return "idle"
    return subscribers >= POPULAR_FROM_SUBSCRIBERS ? "popular" : "regular"
}
