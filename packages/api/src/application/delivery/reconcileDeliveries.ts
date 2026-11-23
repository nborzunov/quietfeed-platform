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
}

/**
 * Re-enqueues email deliveries (for notifications and Digests) that are still
 * pending in PostgreSQL but have no live job: the process died between commit and
 * enqueue, Redis was down, or Redis lost its data. Deterministic job IDs drop a
 * re-add of a job that is still queued, delayed or running, so sweeping twice or
 * from two instances sends nothing twice.
 *
 * Deliveries are created in the same transaction as their notification or Digest,
 * so a missing delivery row cannot occur; a missing job is the case to repair.
 */
export async function reconcileDeliveries(
    deps: ReconcileDeliveriesDeps,
    options: { stuckAfterMs?: number; limit?: number } = {},
): Promise<{ requeued: number }> {
    const stuck = await deps.emailDeliveries.listStuck({
        olderThan: new Date(
            deps.now().getTime() -
                (options.stuckAfterMs ?? STUCK_DELIVERY_AFTER_MS),
        ),
        limit: options.limit ?? RECONCILE_BATCH,
    })
    for (const delivery of stuck) {
        await deps.emailQueue.enqueue(delivery.id, { replaceFinished: true })
    }
    if (stuck.length > 0)
        deps.log.info(
            { requeued: stuck.length },
            "re-enqueued pending email deliveries",
        )
    return { requeued: stuck.length }
}
