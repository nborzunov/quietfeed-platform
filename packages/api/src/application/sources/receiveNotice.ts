import {
    ASK_AGAIN_AFTER_MS,
    leaseTimes,
    madeRequest,
} from "../../domain/sources/noticeLease.js"
import type { NoticeLeaseRepository } from "../../domain/sources/noticeLeaseRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { NoticeHub } from "./noticeHub.js"

export interface ReceiveNoticeDeps {
    noticeLeases: NoticeLeaseRepository
    sources: Pick<SourceRepository, "findByLink" | "bringForward">
    hub: NoticeHub
}

/**
 * The hub asks whether a request came from us, or says that it refuses one.
 * True only for a request we made: the hub then does as asked.
 */
export async function confirmLease(
    question: {
        address: string
        mode: string
        topic: string
        leaseSeconds: number
    },
    deps: ReceiveNoticeDeps,
    now: Date,
    chance: number = Math.random(),
): Promise<boolean> {
    const lease = await deps.noticeLeases.findByAddress(question.address)
    if (!lease || question.topic !== deps.hub.topicOf(lease.rssLink))
        return false
    if (question.mode === "denied") {
        await deps.noticeLeases.ended(
            lease.rssLink,
            new Date(now.getTime() + REFUSED_FOR_MS),
        )
        return false
    }
    if (!madeRequest(lease, question.mode, now)) return false
    if (lease.ending) {
        await deps.noticeLeases.ended(
            lease.rssLink,
            // Removed by then; until then the hub may repeat its question.
            new Date(now.getTime() + ASK_AGAIN_AFTER_MS),
        )
        return true
    }
    const times = leaseTimes(question.leaseSeconds, now, chance)
    if (!times) return false
    await deps.noticeLeases.confirmed(lease.rssLink, times.until, times.renewAt)
    return true
}

const REFUSED_FOR_MS = 24 * 60 * 60 * 1000

/**
 * A message at a lease's address. A signed one makes the Source due, and the
 * ordinary check reads what is new: nothing in the message itself is used.
 */
export async function receiveNotice(
    message: { address: string; signature: string; body: Uint8Array },
    deps: ReceiveNoticeDeps,
    now: Date,
): Promise<"unknown" | "ignored" | "taken"> {
    const lease = await deps.noticeLeases.findByAddress(message.address)
    if (!lease) return "unknown"
    if (
        lease.ending ||
        !deps.hub.signed(lease, message.body, message.signature)
    )
        return "ignored"
    // First: a check that is running looks for it when it ends.
    await deps.noticeLeases.noticed(lease.rssLink, now)
    const source = await deps.sources.findByLink(lease.rssLink)
    const due = source?.refresh.dueForNotice(now)
    if (due) await deps.sources.bringForward([lease.rssLink], due)
    return "taken"
}
