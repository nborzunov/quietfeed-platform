import type {
    DeliveryPolicy,
    EmailDelivery,
} from "../../domain/notifications/emailDelivery.js"
import type { EmailDeliveryRepository } from "../../domain/notifications/emailDeliveryRepository.js"
import type { DeliveryLog, EmailDeliveryQueue } from "./deliveryDeps.js"

/** A pending delivery untouched for this long has probably lost its job. */
export const STUCK_DELIVERY_AFTER_MS = 2 * 60 * 1000
/** Deliveries re-enqueued per sweep; the next sweep continues. */
export const RECONCILE_BATCH = 200

export interface ReconcileDeliveriesDeps {
    emailDeliveries: EmailDeliveryRepository
    emailQueue: EmailDeliveryQueue
    log: DeliveryLog
    now: () => Date
    /** The same policy the workers use (`deliveryPolicy`). */
    policy: DeliveryPolicy
}

/**
 * Re-enqueues email deliveries (for notifications and Digests) that are still
 * pending, or `sending` with an expired claim, in PostgreSQL but have no live
 * job: the process died between commit and enqueue or mid-send, Redis was down,
 * or Redis lost its data. Deterministic job IDs drop a re-add of a job that is
 * still queued, delayed or running, so sweeping twice or from two instances
 * starts nothing twice; a `sending` delivery is re-sent with its idempotency key.
 *
 * The delivery decides (`EmailDelivery.next`, `afterClaim`): a held claim is
 * left alone; one past the provider's idempotency window is failed once the
 * sweep takes its claim; a pending one that used up its attempts is failed (the
 * row is the source of truth, since a dead-lettered job may already be evicted
 * from BullMQ). A pending delivery whose job is still
 * dead-lettered is failed too, but a `sending` one replaces its failed job:
 * BullMQ fails a job that stalled too often, and its email is still
 * recoverable. Every write is a compare-and-set, so a delivery a worker finished
 * meanwhile is never overwritten.
 *
 * Deliveries are created in the same transaction as their notification or Digest,
 * so a missing delivery row cannot occur; a missing job is the case to repair.
 */
export async function reconcileDeliveries(
    deps: ReconcileDeliveriesDeps,
    options: { stuckAfterMs?: number; limit?: number } = {},
): Promise<{ requeued: number; failed: number }> {
    const now = deps.now()
    const stuck = await deps.emailDeliveries.listStuck({
        olderThan: new Date(
            now.getTime() - (options.stuckAfterMs ?? STUCK_DELIVERY_AFTER_MS),
        ),
        limit: options.limit ?? RECONCILE_BATCH,
    })
    let requeued = 0
    let failed = 0
    const fail = async (delivery: EmailDelivery, reason: string) => {
        if (
            await deps.emailDeliveries.transition(
                delivery,
                delivery.markFailed(deps.now(), reason),
            )
        )
            failed++
    }
    for (const delivery of stuck) {
        const step = delivery.next(now, deps.policy)
        // "held" is advisory (this instance's clock): skipping only saves a job;
        // a re-added job would find the claim held by the store's clock anyway.
        if (step.kind === "done" || step.kind === "held") continue
        if (step.kind === "fail") {
            await fail(delivery, step.reason)
            continue
        }
        if (delivery.pastIdempotencyWindow(now)) {
            // Past the window it is failed, never re-sent; `afterClaim` fails it
            // only once the store granted the claim.
            const claim = delivery.afterClaim(
                await deps.emailDeliveries.claim(
                    delivery,
                    deps.policy.claimLeaseMs,
                ),
                now,
            )
            if (claim.kind === "fail") await fail(claim.delivery, claim.reason)
            continue
        }
        const outcome = await deps.emailQueue.enqueue(delivery.id, {
            replaceFinished: true,
            replaceFailed: delivery.survivesDeadLetter,
        })
        if (outcome === "dead-lettered") {
            await fail(delivery, "Email job dead-lettered")
            continue
        }
        requeued++
    }
    if (requeued > 0)
        deps.log.info({ requeued }, "re-enqueued pending email deliveries")
    if (failed > 0)
        deps.log.warn(
            { failed },
            "failed email deliveries that cannot be retried",
        )
    return { requeued, failed }
}
