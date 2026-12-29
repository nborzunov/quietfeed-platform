import {
    ASK_AGAIN_AFTER_MS,
    leaseRequest,
    type NoticeLease,
} from "../../domain/sources/noticeLease.js"
import type { NoticeLeaseRepository } from "../../domain/sources/noticeLeaseRepository.js"
import type { PlatformsOff } from "../../domain/sources/platformsOff.js"
import { HubUnavailable, type NoticeHub } from "./noticeHub.js"

/** Requests in one run: 5,000 channels are asked for within an hour. */
const ASKED_AT_A_TIME = 100

export interface KeepNoticeLeasesDeps {
    noticeLeases: NoticeLeaseRepository
    hub: NoticeHub
    platformsOff: PlatformsOff
    /** A value nobody can guess. */
    randomKey: () => string
    log: { warn: (facts: object, message: string) => void }
}

/**
 * Asks the hub for Notices of each followed channel, again before a lease
 * ends, and to stop for channels nobody follows any more. It works from what
 * is stored, so subscribing, unsubscribing and erasing an account never wait
 * for the hub. A hub that takes no requests is left alone until the next run.
 */
export async function keepNoticeLeases(
    deps: KeepNoticeLeasesDeps,
    clock: () => Date = () => new Date(),
    signal?: AbortSignal,
): Promise<void> {
    const { noticeLeases, hub } = deps
    await noticeLeases.matchFollowers(clock())
    const missing = await noticeLeases.listWithout(ASKED_AT_A_TIME)
    await noticeLeases.add(
        missing.map((rssLink) => ({
            rssLink,
            address: deps.randomKey(),
            secret: deps.randomKey(),
        })),
        clock(),
    )
    for (const lease of await noticeLeases.listDue(clock(), ASKED_AT_A_TIME)) {
        if (signal?.aborted) return
        const now = clock()
        if (over(lease, now)) {
            await noticeLeases.remove(lease.rssLink)
            continue
        }
        // Before asking: the hub may ask back before it answers. One that
        // takes no request goes behind the others.
        await noticeLeases.asked(
            lease.rssLink,
            now,
            new Date(now.getTime() + ASK_AGAIN_AFTER_MS),
        )
        // Its Sources are not checked, so a Notice would change nothing.
        if (!lease.ending && deps.platformsOff.holds(lease.rssLink)) continue
        try {
            await hub.ask(leaseRequest(lease), lease)
        } catch (error) {
            if (!(error instanceof HubUnavailable)) throw error
            deps.log.warn(
                { err: error, rssLink: lease.rssLink },
                "the hub for Notices takes no requests",
            )
            return
        }
    }
}

/** Nobody needs the lease, and the hub has nothing left to end. */
const over = (lease: NoticeLease, now: Date): boolean =>
    lease.ending &&
    (lease.leaseUntil === undefined ||
        lease.leaseUntil.getTime() <= now.getTime())
