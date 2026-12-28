import type {
    PlatformAttempts,
    PlatformGroup,
    RefreshResultName,
} from "./platformHealth.js"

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
    /**
     * Each platform's Sources that loaded before and were tried after `since`,
     * by how the last attempt of each ended.
     */
    attemptsSince(since: Date): Promise<PlatformAttempts[]>
    /**
     * Notes that the operator is told about the platform now. False when they
     * were told after `toldBefore`; of several instances asking, one gets true.
     */
    claimAlert(
        platform: PlatformGroup,
        now: Date,
        toldBefore: Date,
    ): Promise<boolean>
}
