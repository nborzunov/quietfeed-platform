import type { EmailDelivery, EmailDeliveryTarget } from "./emailDelivery.js"

export interface EmailDeliveryRepository {
    /**
     * Inserts a delivery unless its target already has one (unique per target).
     * Returns the stored delivery and whether this call created it.
     */
    enqueue(
        delivery: EmailDelivery,
    ): Promise<{ delivery: EmailDelivery; created: boolean }>
    enqueueMany(deliveries: readonly EmailDelivery[]): Promise<EmailDelivery[]>
    listByNotificationIds(notificationIds: string[]): Promise<EmailDelivery[]>
    findById(id: string): Promise<EmailDelivery | null>
    findByTarget(target: EmailDeliveryTarget): Promise<EmailDelivery | null>
    /**
     * Compare-and-set: stores `to` only while the stored delivery still has
     * `from`'s status, attempts and `updatedAt` (every claim moves `updatedAt`,
     * so two runs taking over the same expired claim cannot both win). Returns false when another run (a worker or
     * the reconciler) changed it first, so no writer overwrites another's result.
     */
    transition(from: EmailDelivery, to: EmailDelivery): Promise<boolean>
    /**
     * Claims `from` for one run (`markSending`), with the store's clock: it
     * succeeds only while the stored delivery still equals `from` and is pending,
     * or `sending` with a claim older than `leaseMs` by the store's clock, and
     * stamps the claim time with that clock. So instances whose clocks disagree
     * can never take over a claim inside its lease. Returns the claimed delivery,
     * or null.
     */
    claim(from: EmailDelivery, leaseMs: number): Promise<EmailDelivery | null>
    /**
     * Pending and sending deliveries not updated since `olderThan`, oldest
     * first, for the reconciler.
     */
    listStuck(input: {
        olderThan: Date
        limit: number
    }): Promise<EmailDelivery[]>
}
