import type { PlatformGroup, RefreshResultName } from "./platformHealth.js"

/** Refreshes of one platform that ended one way. */
export type RefreshCount = {
    platform: PlatformGroup
    result: RefreshResultName
    refreshes: number
}

/** What the operator is told about each platform. Every instance shares it. */
export interface PlatformHealthRepository {
    /** Counts one refresh. */
    record(
        platform: PlatformGroup,
        result: RefreshResultName,
        at: Date,
    ): Promise<void>
    /** The refreshes since `since`, to the hour; a pair that never happened is left out. */
    countsSince(since: Date): Promise<RefreshCount[]>
    /** Deletes the counts from before `before`. */
    forgetBefore(before: Date): Promise<void>
}
