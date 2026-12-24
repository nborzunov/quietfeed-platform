import {
    deliverEmail,
    type DeliverEmailDeps,
} from "../../application/delivery/deliverEmail.js"
import {
    reconcileDeliveries,
    type ReconcileDeliveriesDeps,
} from "../../application/delivery/reconcileDeliveries.js"
import type { JobLog, JobRuntime } from "../queue/jobRuntime.js"
import type { EmailDeliveryJobData } from "./bullmqEmailQueue.js"

export const RECONCILE_SCHEDULE_ID = "delivery.reconcile"
export const RECONCILE_EVERY_MS = 3 * 60 * 1000
/** Emails one instance sends at once. */
export const EMAIL_CONCURRENCY = 5

/** The `email.deliver` jobs and the scheduled `delivery.reconcile` sweep. */
export function registerDeliveryJobs(
    jobs: JobRuntime,
    deps: DeliverEmailDeps &
        ReconcileDeliveriesDeps & { log: Pick<JobLog, "error"> },
    options: {
        reconcileEveryMs?: number
        /** How long a delivery stays pending before the sweep re-enqueues it. */
        stuckAfterMs?: number
        onDeliveryFailed?: () => void
    } = {},
): void {
    jobs.configureQueue("email", { concurrency: EMAIL_CONCURRENCY })
    jobs.handle<EmailDeliveryJobData>("email.deliver", async (job) => {
        const outcome = await deliverEmail(deps, {
            deliveryId: job.data.deliveryId,
            attempt: job.attemptsMade + 1,
        })
        if (outcome === "failed") {
            options.onDeliveryFailed?.()
            deps.log.error(
                { deliveryId: job.data.deliveryId, jobId: job.id },
                "email delivery failed without retrying",
            )
        }
        return { outcome }
    })

    jobs.configureQueue("reconcile", { concurrency: 1, globalConcurrency: 1 })
    jobs.handle("delivery.reconcile", async () => {
        const { failed, requeued } = await reconcileDeliveries(deps, {
            stuckAfterMs: options.stuckAfterMs,
        })
        if (failed > 0) options.onDeliveryFailed?.()
        return { requeued }
    })
    jobs.schedule({
        id: RECONCILE_SCHEDULE_ID,
        jobName: "delivery.reconcile",
        every: options.reconcileEveryMs ?? RECONCILE_EVERY_MS,
    })
}
