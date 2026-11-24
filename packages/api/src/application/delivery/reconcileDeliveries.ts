import type { EmailDeliveryRepository } from "../../domain/notifications/emailDeliveryRepository.js"
import type { DeliveryLog, EmailDeliveryQueue } from "./deliveryDeps.js"

/** A pending delivery untouched for this long has probably lost its job. */
export const STUCK_DELIVERY_AFTER_MS = 2 * 60 * 1000
/** A delivery's own retry budget: claims before it is failed (as many as job attempts). */
export const DEFAULT_DELIVERY_ATTEMPTS = 5
/** Deliveries re-enqueued per sweep; the next sweep continues. */
export const RECONCILE_BATCH = 200

export interface ReconcileDeliveriesDeps {
    emailDeliveries: EmailDeliveryRepository
    emailQueue: EmailDeliveryQueue
    log: DeliveryLog
    now: () => Date
}

/**
 * Re-enqueues email deliveries (for notifications and Digests) that are still
 * pending or `sending` in PostgreSQL but have no live job: the process died
 * between commit and enqueue or mid-send, Redis was down, or Redis lost its data.
 * Deterministic job IDs drop a re-add of a job that is still queued, delayed or
 * running, so sweeping twice or from two instances sends nothing twice; a
 * `sending` delivery is re-sent with its idempotency key.
 *
 * Never resurrects one that is used up: the row's own attempts are the source of
 * truth (a dead-lettered job may already be evicted from BullMQ), and a job
 * still in the failed set also fails it. Every write is a compare-and-set, so a
 * delivery a worker finished meanwhile is never overwritten.
 *
 * Deliveries are created in the same transaction as their notification or Digest,
 * so a missing delivery row cannot occur; a missing job is the case to repair.
 */
export async function reconcileDeliveries(
    deps: ReconcileDeliveriesDeps,
    options: {
        stuckAfterMs?: number
        limit?: number
        maxAttempts?: number
    } = {},
): Promise<{ requeued: number }> {
    const maxAttempts = options.maxAttempts ?? DEFAULT_DELIVERY_ATTEMPTS
    const stuck = await deps.emailDeliveries.listStuck({
        olderThan: new Date(
            deps.now().getTime() -
                (options.stuckAfterMs ?? STUCK_DELIVERY_AFTER_MS),
        ),
        limit: options.limit ?? RECONCILE_BATCH,
    })
    let requeued = 0
    let failed = 0
    const fail = async (delivery: (typeof stuck)[number], reason: string) => {
        if (
            await deps.emailDeliveries.transition(
                delivery,
                delivery.markFailed(deps.now(), reason),
            )
        )
            failed++
    }
    for (const delivery of stuck) {
        if (delivery.usedUp(maxAttempts)) {
            await fail(delivery, `Used up its ${maxAttempts} attempts`)
            continue
        }
        const outcome = await deps.emailQueue.enqueue(delivery.id, {
            replaceFinished: true,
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
            "failed email deliveries that used up their attempts",
        )
    return { requeued }
}
