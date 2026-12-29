/**
 * What we agreed with a platform's hub for one Source. A Notice is the hub's
 * message that the Source has something new or changed; the lease is how long
 * the hub keeps sending them before we must ask again (#138).
 */
export type NoticeLease = {
    rssLink: string
    /** The part of the callback address that can't be guessed. */
    address: string
    /** What the hub signs its Notices with. */
    secret: string
    /** When we last asked the hub to start, renew or end the lease. */
    askedAt?: Date
    leaseUntil?: Date
    noticedAt?: Date
    /** Nobody follows the Source any more: the lease is to be ended. */
    ending: boolean
}

export type NoticeRequest = "subscribe" | "unsubscribe"

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

/** What we ask for: the most YouTube's hub gives (tried on 2026-12-29). */
export const LEASE_WANTED_MS = 10 * DAY_MS
/** The hub confirms within seconds; after this long we ask again. */
export const ASK_AGAIN_AFTER_MS = 60 * MINUTE_MS
/** A longer lease is not believed, so that a mistake can't slow the checks for good. */
const LONGEST_LEASE_MS = 30 * DAY_MS

export const leaseRequest = (lease: NoticeLease): NoticeRequest =>
    lease.ending ? "unsubscribe" : "subscribe"

/**
 * Whether the hub's question is about a request we made. It may ask twice,
 * when our first answer was lost.
 */
export function madeRequest(
    lease: NoticeLease,
    mode: string,
    now: Date,
): boolean {
    return (
        mode === leaseRequest(lease) &&
        lease.askedAt !== undefined &&
        now.getTime() - lease.askedAt.getTime() < ASK_AGAIN_AFTER_MS
    )
}

/**
 * Until when a lease of `seconds` runs, and when to renew it: after 60 to 80
 * per cent of it, by `chance` (0 to 1), so that channels followed together
 * are not all renewed together. Undefined when the length makes no sense.
 */
export function leaseTimes(
    seconds: number,
    now: Date,
    chance: number,
): { until: Date; renewAt: Date } | undefined {
    if (!Number.isFinite(seconds) || seconds <= 0) return undefined
    const length = Math.min(seconds * 1000, LONGEST_LEASE_MS)
    return {
        until: new Date(now.getTime() + length),
        renewAt: new Date(now.getTime() + length * (0.6 + 0.2 * chance)),
    }
}

/** The lease runs at `now`; one that is ending is no longer counted on. */
export const leaseActive = (lease: NoticeLease, now: Date): boolean =>
    !lease.ending &&
    lease.leaseUntil !== undefined &&
    lease.leaseUntil.getTime() > now.getTime()
