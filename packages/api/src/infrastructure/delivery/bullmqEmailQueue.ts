import type { EmailDeliveryQueue } from "../../application/delivery/deliveryDeps.js"
import type { JobRuntime } from "../queue/jobRuntime.js"
import { deterministicJobId } from "../queue/jobs.js"

export type EmailDeliveryJobData = { deliveryId: string }

/** One job per delivery, so every duplicate add (retry, second instance, sweep) collapses. */
export function emailDeliveryJobId(deliveryId: string): string {
    return deterministicJobId("email.deliver", deliveryId)
}

export function bullmqEmailDeliveryQueue(jobs: JobRuntime): EmailDeliveryQueue {
    return {
        async enqueue(deliveryId, options = {}) {
            const jobId = emailDeliveryJobId(deliveryId)
            if (options.replaceFinished) {
                // A finished job keeps its ID until BullMQ removes it, which would
                // drop the re-add of a delivery that PostgreSQL still lists as pending.
                // A failed job stays dead-lettered unless the caller replaces it.
                const existing = await jobs.queue("email").getJob(jobId)
                if (existing) {
                    const state = await existing.getState()
                    if (state === "failed" && !options.replaceFailed)
                        return "dead-lettered"
                    if (state === "completed" || state === "failed")
                        await existing.remove()
                }
            }
            await jobs.enqueue<EmailDeliveryJobData>(
                "email.deliver",
                { deliveryId },
                { jobId },
            )
            return "queued"
        },
    }
}
