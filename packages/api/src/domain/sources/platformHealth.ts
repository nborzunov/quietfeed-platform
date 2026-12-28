import { SourceUnavailable, type FailureReason } from "./refreshPolicy.js"
import { PrivateProfile } from "./source.js"
import { platformOf, PLATFORM_NAMES, type PlatformName } from "./sourceLink.js"

/** What refreshes are counted by: a platform, or `rss` for every other Source. */
export type PlatformGroup = PlatformName | "rss"
export const PLATFORM_GROUPS: readonly PlatformGroup[] = [
    ...PLATFORM_NAMES,
    "rss",
]

/** How a refresh ended: it worked, or why it did not. */
export type RefreshResultName = "worked" | FailureReason

export function platformGroupOf(rssLink: string): PlatformGroup {
    return platformOf(rssLink) ?? "rss"
}

/** Why a refresh failed, as one of the few reasons the operator sees. */
export function failureReasonOf(error: unknown): FailureReason {
    if (error instanceof SourceUnavailable) return error.failureReason
    if (error instanceof PrivateProfile) return "not-found"
    // Without a fault it broke while storing what the Source sent.
    if (!(error instanceof Error && "fault" in error)) return "ours"
    if (error.fault === "ours") return "ours"
    return error.fault === "source" ? "unreadable" : "no-answer"
}

/** The operator reads refreshes counted over this long. */
export const REFRESHES_COUNTED_OVER_MS = 24 * 60 * 60 * 1000
/** Counts older than this are deleted. */
export const REFRESHES_KEPT_MS = 7 * 24 * 60 * 60 * 1000

/** The operator's retries of one platform start this far apart, */
const RETRY_EVERY_MS = 60 * 1000
/** or closer, so that the last one starts within this long. */
const RETRIES_WITHIN_MS = 3 * 60 * 60 * 1000

/** When to try each of `count` Sources again, so that they are not all due at once. */
export function retryTimes(count: number, now: Date): Date[] {
    const step = Math.min(RETRY_EVERY_MS, RETRIES_WITHIN_MS / count)
    return Array.from(
        { length: count },
        (_, index) => new Date(Math.round(now.getTime() + index * step)),
    )
}

/** A platform's Sources tried lately, and those whose last attempt failed. */
export type PlatformAttempts = {
    platform: PlatformGroup
    tried: number
    failed: number
}

/** Whether a platform fails is judged by the Sources tried this recently. */
export const PLATFORM_JUDGED_OVER_MS = 6 * 60 * 60 * 1000
/** While it goes on failing, the operator is told again this often. */
export const PLATFORM_ALERT_AGAIN_AFTER_MS = 6 * 60 * 60 * 1000
/** Fewer failing Sources than this say nothing about their platform. */
const FAILING_SOURCES_AT_LEAST = 3

/**
 * Most refreshes of the platform fail. It counts Sources, not refreshes: a
 * failing Source is tried far more often than one that works, so a few broken
 * ones would soon outnumber the rest.
 */
export function mostRefreshesFail(attempts: PlatformAttempts): boolean {
    const { tried, failed } = attempts
    return failed >= FAILING_SOURCES_AT_LEAST && failed * 2 > tried
}
