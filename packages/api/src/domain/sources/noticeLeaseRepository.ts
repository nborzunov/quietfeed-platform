import type { NoticeLease } from "./noticeLease.js"

export interface NoticeLeaseRepository {
    find(rssLink: string): Promise<NoticeLease | undefined>
    findByAddress(address: string): Promise<NoticeLease | undefined>
    /** Followed Sources whose platform has a hub and that have no lease yet. */
    listWithout(limit: number): Promise<string[]>
    /** Adds leases still to be asked for; one that exists stays as it is. */
    add(
        leases: readonly Pick<NoticeLease, "rssLink" | "address" | "secret">[],
        now: Date,
    ): Promise<void>
    /**
     * Marks the leases nobody needs any more as ending, and those followed
     * again as not; each change is asked for at once.
     */
    matchFollowers(now: Date): Promise<void>
    /** Leases to ask the hub about at `now`, longest waiting first. */
    listDue(now: Date, limit: number): Promise<NoticeLease[]>
    asked(rssLink: string, at: Date, askAgainAt: Date): Promise<void>
    confirmed(rssLink: string, until: Date, renewAt: Date): Promise<void>
    /** The lease is over; `keepNoticeLeases` looks at it again at `askAgainAt`. */
    ended(rssLink: string, askAgainAt: Date): Promise<void>
    noticed(rssLink: string, at: Date): Promise<void>
    remove(rssLink: string): Promise<void>
}
