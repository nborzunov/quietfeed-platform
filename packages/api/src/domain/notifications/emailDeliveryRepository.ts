import type { EmailDelivery, EmailDeliveryTarget } from "./emailDelivery.js"

export interface EmailDeliveryRepository {
    /**
     * Inserts a delivery unless its target already has one (unique per target).
     * Returns the stored delivery and whether this call created it.
     */
    enqueue(
        delivery: EmailDelivery,
    ): Promise<{ delivery: EmailDelivery; created: boolean }>
    findById(id: string): Promise<EmailDelivery | null>
    findByTarget(target: EmailDeliveryTarget): Promise<EmailDelivery | null>
    save(delivery: EmailDelivery): Promise<void>
    /**
     * Stores a `sending` delivery only if the stored one is still pending.
     * Returns false when another run already claimed or finished it.
     */
    claim(sending: EmailDelivery): Promise<boolean>
    /**
     * Pending and sending deliveries not updated since `olderThan`, oldest
     * first, for the reconciler.
     */
    listStuck(input: {
        olderThan: Date
        limit: number
    }): Promise<EmailDelivery[]>
}
