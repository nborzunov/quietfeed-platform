import { randomUUID } from "node:crypto"
import { after } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { UnrecoverableError, type Job } from "bullmq"
import type { JobName, QueueName } from "../../domain/events/catalog.js"
import {
    JobRuntime,
    type EnqueueOptions,
    type JobHandler,
    type JobRuntimeOptions,
} from "../../infrastructure/queue/jobRuntime.js"
import { JOB_QUEUES } from "../../infrastructure/queue/jobs.js"
import {
    closeRedisConnection,
    createRedisConnection,
    waitForRedis,
} from "../../infrastructure/redis/redisConnection.js"

export const quietLog = { debug() {}, info() {}, warn() {}, error() {} }

/** This test file's connections; every runtime of the file shares them. */
async function connect() {
    const url = process.env.TEST_REDIS_URL
    if (!url)
        throw new Error(
            "This test needs Redis. `pnpm test` and `pnpm test:related` start one in Docker; otherwise set TEST_REDIS_URL to a disposable Redis.",
        )
    const producer = createRedisConnection(url, "producer")
    const worker = createRedisConnection(url, "worker")
    if (!(await waitForRedis(producer, 10_000))) {
        producer.disconnect()
        worker.disconnect()
        throw new Error("The Redis of TEST_REDIS_URL does not answer")
    }
    return { producer, worker }
}

let connected: ReturnType<typeof connect> | undefined
const runtimes: JobRuntime[] = []
after(async () => {
    if (!connected) return
    await Promise.all(runtimes.map((jobs) => jobs.close()))
    const { producer, worker } = await connected
    await Promise.all([producer, worker].map(closeRedisConnection))
})

/** Retries wait a millisecond, unless the job names its own backoff. */
class TestJobs extends JobRuntime {
    override enqueue<Data>(
        jobName: JobName,
        data: Data,
        options: EnqueueOptions = {},
    ): Promise<Job<Data>> {
        return super.enqueue(jobName, data, {
            backoff: { type: "fixed", delay: 1 },
            ...options,
        })
    }
}

/** One attempt of a job: what its handler returned or threw. */
export type JobRun = {
    jobName: string
    data: unknown
    result?: unknown
    error?: unknown
}

/** An instance that records its runs and has no schedules: a test's clock is not theirs. */
class WorkingJobs extends TestJobs {
    readonly runs: JobRun[] = []
    /** Queues this instance works on. */
    readonly working = new Set<QueueName>()

    constructor(
        options: JobRuntimeOptions,
        private readonly limit: number,
    ) {
        super(options)
    }

    override schedule(): void {}

    override handle<Data>(jobName: JobName, handler: JobHandler<Data>): void {
        const queue = JOB_QUEUES[jobName]
        this.working.add(queue)
        super.handle<Data>(jobName, async (job, context) => {
            const run: JobRun = { jobName, data: job.data }
            this.runs.push(run)
            // Paused now, the queue starts no job after this one.
            if (this.runs.length === this.limit) await this.queue(queue).pause()
            try {
                return (run.result = await handler(job, context))
            } catch (error) {
                run.error = error
                throw error
            }
        })
    }

    /** Nothing runs any more, and nothing is left to run (or may be run). */
    async done(): Promise<boolean> {
        const limited = this.runs.length >= this.limit
        const counts = await Promise.all(
            [...this.working].map((name) =>
                this.queue(name).getJobCountByTypes(
                    "active",
                    ...(limited
                        ? []
                        : (["waiting", "prioritized", "delayed"] as const)),
                ),
            ),
        )
        return counts.every((count) => count === 0)
    }
}

/** Waits for a condition; fails after `timeoutMs`. */
export async function until(
    condition: () => boolean | Promise<boolean>,
    timeoutMs = 20_000,
): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (!(await condition())) {
        if (Date.now() > deadline)
            throw new Error(`Still not so after ${timeoutMs} ms: ${condition}`)
        await sleep(5)
    }
}

export type TestQueues = Awaited<ReturnType<typeof testQueues>>

/**
 * The job queues the app runs on: BullMQ on a disposable Redis, empty and
 * apart from every other call's. Pass `jobs` to the app's own adapters
 * (`bullmqOlderPostsQueue(queues.jobs)`). Nothing runs until `work`.
 */
export async function testQueues() {
    const connections = await (connected ??= connect())
    const options = {
        ...connections,
        prefix: `test-${randomUUID()}`,
        log: quietLog,
        retryDelayMs: 100,
    }
    const track = <Jobs extends JobRuntime>(jobs: Jobs) => {
        runtimes.push(jobs)
        return jobs
    }
    const jobs = track(new TestJobs(options))

    /**
     * Runs jobs as an API instance does, with the handlers `register` gives
     * it, until none is left; or, with `runs`, exactly that many attempts, for
     * one queue that runs one job at a time. Returns every attempt in the
     * order they started.
     */
    async function work(
        register: (jobs: JobRuntime) => void,
        { runs = Infinity }: { runs?: number } = {},
    ): Promise<JobRun[]> {
        const instance = track(new WorkingJobs(options, runs))
        register(instance)
        instance.start()
        await instance.schedulersReady()
        try {
            await until(async () => {
                if (instance.runs.length < runs && runs !== Infinity)
                    return false
                // Twice: a job of one queue may add to a queue counted before it.
                return (await instance.done()) && (await instance.done())
            })
        } finally {
            await instance.close()
            for (const name of instance.working) await jobs.queue(name).resume()
        }
        return instance.runs
    }

    return {
        jobs,
        /** Another API instance on the same queues, with schedules; the test starts it. */
        instance: () => track(new JobRuntime(options)),
        work,
        /** The jobs waiting to run, the next one first. */
        waiting: async <Data>(name: QueueName): Promise<Job<Data>[]> => [
            ...(await jobs.queue(name).getJobs(["waiting"], 0, -1, true)),
            ...(await jobs.queue(name).getJobs(["prioritized"], 0, -1, true)),
        ],
        /** When jobs started, by Redis's clock: its event stream numbers events by time. */
        async startTimes(name: QueueName): Promise<number[]> {
            const events = await connections.producer.xrange(
                jobs.queue(name).toKey("events"),
                "-",
                "+",
            )
            return events
                .filter(([, [, event]]) => event === "active")
                .map(([id]) => Number(id.split("-")[0]))
        },
        /**
         * BullMQ fails every waiting job for good without its handler hearing
         * of it, as it does with one that stalls too often.
         */
        giveUp: (jobName: JobName) =>
            work((instance) =>
                instance.handle(jobName, async () => {
                    throw new UnrecoverableError(
                        "job stalled more than allowable limit",
                    )
                }),
            ),
    }
}

/**
 * `queue` with a switch for outages: while `redis.down`, or for the next
 * `redis.blips` calls, every method fails as it does without Redis.
 */
export function withOutages<Queue extends object>(queue: Queue) {
    const redis = { down: false, blips: 0 }
    const switched = new Proxy(queue, {
        get(target, key) {
            const method: unknown = Reflect.get(target, key)
            if (typeof method !== "function") return method
            return async (...args: unknown[]) => {
                if (redis.down || redis.blips > 0) {
                    if (!redis.down) redis.blips--
                    throw new Error("Redis is down")
                }
                return Reflect.apply(method, target, args)
            }
        },
    })
    return { queue: switched, redis }
}
