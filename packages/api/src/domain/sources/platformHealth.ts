import { SourceUnavailable, type FailureReason } from "./refreshPolicy.js"
import { PrivateProfile } from "./source.js"
import { platformOf, type PlatformName } from "./sourceLink.js"

/** What refreshes are counted by: a platform, or `rss` for every other Source. */
export type PlatformGroup = PlatformName | "rss"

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
