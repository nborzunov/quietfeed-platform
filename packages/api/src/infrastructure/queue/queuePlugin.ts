import fp from "fastify-plugin"
import { JobRuntime, type JobRuntimeOptions } from "./jobRuntime.js"

declare module "fastify" {
    interface FastifyInstance {
        jobs: JobRuntime
    }
}

/**
 * Decorates `app.jobs`. Plugins register handlers and schedules while the app
 * loads; workers start once it is ready and drain when it closes.
 */
export const queuePlugin = fp<{ onFailure?: JobRuntimeOptions["onFailure"] }>(
    async function queuePlugin(fastify, { onFailure }) {
        const jobs = new JobRuntime({
            producer: fastify.redis.connect("producer"),
            worker: fastify.redis.connect("worker"),
            onFailure,
            log: fastify.log.child({ component: "jobs" }),
        })
        fastify.decorate("jobs", jobs)
        fastify.addHook("onReady", async () => {
            jobs.start()
        })
        fastify.addHook("onClose", async () => {
            await jobs.close()
        })
    },
    { name: "jobs", dependencies: ["redis"] },
)
