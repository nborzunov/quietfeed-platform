import {
    deliverPush,
    type DeliverPushDeps,
} from "../../application/push/deliverPush.js"
import type { PushJob, PushQueue } from "../../application/push/pushDelivery.js"
import type { JobRuntime } from "../queue/jobRuntime.js"
import { deterministicJobId } from "../queue/jobs.js"

/** Pushes one instance sends at once. */
export const PUSH_CONCURRENCY = 10

/** One job per notification and browser, so duplicate adds collapse. */
export function bullmqPushQueue(jobs: JobRuntime): PushQueue {
    return {
        async enqueue(job) {
            await jobs.enqueue<PushJob>("push.deliver", job, {
                jobId: deterministicJobId(
                    "push.deliver",
                    job.notificationId,
                    job.deviceId,
                ),
            })
        },
    }
}

export function registerPushJobs(
    jobs: JobRuntime,
    deps: DeliverPushDeps,
): void {
    jobs.configureQueue("push", { concurrency: PUSH_CONCURRENCY })
    jobs.handle<PushJob>("push.deliver", async (job) => ({
        outcome: await deliverPush(deps, job.data),
    }))
}
