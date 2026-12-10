import { Queue, UnrecoverableError, Worker, type Job } from "bullmq"
import type { Redis } from "ioredis"
import {
    QUEUE_NAMES,
    type JobName,
    type QueueName,
} from "../../domain/events/catalog.js"
import { DEFAULT_JOB_OPTIONS, JOB_QUEUES } from "./jobs.js"

export interface JobLog {
    debug(details: object, message: string): void
    info(details: object, message: string): void
    warn(details: object, message: string): void
    error(details: object, message: string): void
}

export interface JobContext {
    /** Aborts when the instance shuts down; long handlers stop at a safe point. */
    signal: AbortSignal
    /** The worker's lock token, for moving the job (`job.moveToDelayed`). */
    token?: string
}

export type JobHandler<Data = unknown> = (
    job: Job<Data>,
    context: JobContext,
) => Promise<unknown>

export interface QueueSettings {
    /** Jobs one instance runs at once on this queue. Default 1. */
    concurrency?: number
    /** Jobs all instances together run at once on this queue. */
    globalConcurrency?: number
    /** Jobs all instances together start per `duration` milliseconds. */
    rateLimit?: { max: number; duration: number }
}

export interface JobSchedule {
    /** Stable scheduler ID; every instance upserts the same one. */
    id: string
    jobName: JobName
    /** Milliseconds between runs; or use `pattern`. */
    every?: number
    /** Cron pattern, evaluated in `tz` (default UTC). */
    pattern?: string
    tz?: string
    data?: unknown
}

export interface EnqueueOptions {
    /** Use `deterministicJobId` so duplicate adds collapse into one job. */
    jobId?: string
    delay?: number
    attempts?: number
    /** 1 is the highest; jobs without one run before any prioritized job. */
    priority?: number
    /** Ahead of the other waiting jobs without a priority, not behind them. */
    lifo?: boolean
    backoff?: { type: "exponential" | "fixed"; delay: number }
}

export interface JobRuntimeOptions {
    /** Fail-fast connection for queues (adding jobs, schedulers, counts). */
    producer: Redis
    /** Blocking connection for workers; BullMQ duplicates it as needed. */
    worker: Redis
    log: JobLog
    onFailure?: (error: Error, job: string, deadLettered: boolean) => void
    /** Key prefix, so tests can isolate their queues. */
    prefix?: string
    /** Delay between attempts to register schedulers while Redis is down. */
    retryDelayMs?: number
}

const ERROR_LOG_INTERVAL_MS = 30_000

/**
 * Owns every BullMQ queue, worker and job scheduler of one API instance.
 *
 * Schedulers are upserted by every instance under the same ID; BullMQ keeps one
 * scheduler and creates one job per tick, which exactly one worker takes.
 * Workers start in `start()` and drain active jobs in `close()`.
 */
export class JobRuntime {
    readonly #queues = new Map<QueueName, Queue>()
    readonly #handlers = new Map<JobName, JobHandler<never>>()
    readonly #settings = new Map<QueueName, QueueSettings>()
    readonly #schedules = new Map<string, JobSchedule>()
    readonly #workers: Worker[] = []
    readonly #shutdown = new AbortController()
    readonly #lastErrorLog = new Map<string, number>()
    #started = false
    #schedulersReady: Promise<void> = Promise.resolve()

    constructor(private readonly options: JobRuntimeOptions) {
        for (const name of QUEUE_NAMES) {
            const queue = new Queue(name, {
                connection: options.producer,
                prefix: options.prefix,
                defaultJobOptions: DEFAULT_JOB_OPTIONS,
            })
            queue.on("error", (error) => this.#logError("queues", error))
            this.#queues.set(name, queue)
        }
        options.producer.on("ready", this.#onReconnect)
    }

    queue(name: QueueName): Queue {
        const queue = this.#queues.get(name)
        if (!queue) throw new Error(`Unknown queue ${name}`)
        return queue
    }

    get queues(): Queue[] {
        return [...this.#queues.values()]
    }

    /** Registers the handler for a job. Call before `start()`. */
    handle<Data>(jobName: JobName, handler: JobHandler<Data>): void {
        if (this.#started) throw new Error("Register handlers before start()")
        if (this.#handlers.has(jobName)) {
            throw new Error(`A handler for ${jobName} is already registered`)
        }
        this.#handlers.set(jobName, handler as JobHandler<never>)
    }

    configureQueue(name: QueueName, settings: QueueSettings): void {
        if (this.#started) throw new Error("Configure queues before start()")
        this.#settings.set(name, { ...this.#settings.get(name), ...settings })
    }

    /** Registers a repeating job. Call before `start()`. */
    schedule(schedule: JobSchedule): void {
        if (this.#started) throw new Error("Register schedules before start()")
        if (
            (schedule.every === undefined) ===
            (schedule.pattern === undefined)
        ) {
            throw new Error(`Schedule ${schedule.id} needs every or pattern`)
        }
        this.#schedules.set(schedule.id, schedule)
    }

    /** Adds a job to its queue. Rejects quickly while Redis is down. */
    async enqueue<Data>(
        jobName: JobName,
        data: Data,
        options: EnqueueOptions = {},
    ): Promise<Job<Data>> {
        return this.queue(JOB_QUEUES[jobName]).add(jobName, data, options)
    }

    /**
     * Starts a worker for every queue that has handlers and registers the
     * schedulers in the background, retrying until Redis is reachable.
     */
    start(): void {
        if (this.#started) return
        this.#started = true
        const queueNames = new Set(
            [...this.#handlers.keys()].map((jobName) => JOB_QUEUES[jobName]),
        )
        for (const name of queueNames) this.#workers.push(this.#worker(name))
        this.#schedulersReady = this.#ensureSchedulers()
    }

    /** Resolves once schedulers and queue settings are stored in Redis. */
    schedulersReady(): Promise<void> {
        return this.#schedulersReady
    }

    /** Jobs in the dead-letter state, per queue. Rejects while Redis is down. */
    async deadLetterCounts(): Promise<Record<QueueName, number>> {
        const entries = await Promise.all(
            QUEUE_NAMES.map(
                async (name) =>
                    [name, await this.queue(name).getFailedCount()] as const,
            ),
        )
        return Object.fromEntries(entries) as Record<QueueName, number>
    }

    /** Stops taking jobs, lets active jobs finish (signalling them), then closes queues. */
    async close(): Promise<void> {
        this.options.producer.off("ready", this.#onReconnect)
        this.#shutdown.abort()
        await Promise.allSettled(this.#workers.map((worker) => worker.close()))
        await Promise.allSettled(this.queues.map((queue) => queue.close()))
    }

    #worker(name: QueueName): Worker {
        const settings = this.#settings.get(name) ?? {}
        const worker = new Worker(
            name,
            (job, token, signal) => this.#run(job, signal, token),
            {
                connection: this.options.worker,
                prefix: this.options.prefix,
                concurrency: settings.concurrency ?? 1,
                ...(settings.rateLimit ? { limiter: settings.rateLimit } : {}),
            },
        )
        worker.on("error", (error) => this.#logError(`worker:${name}`, error))
        worker.on("failed", (job, error) => {
            if (!job) return
            // BullMQ sets finishedOn only when the job will not be retried.
            const deadLettered = job.finishedOn !== undefined
            this.options.onFailure?.(error, job.name, deadLettered)
            this.options.log[deadLettered ? "error" : "warn"](
                {
                    queue: name,
                    jobName: job.name,
                    jobId: job.id,
                    attemptsMade: job.attemptsMade,
                    maxAttempts: job.opts.attempts ?? 1,
                    deadLettered,
                    err: error,
                },
                deadLettered ? "job dead-lettered" : "job attempt failed",
            )
        })
        worker.on("stalled", (jobId) => {
            this.options.log.warn(
                { queue: name, jobId },
                "job stalled and will run again",
            )
        })
        return worker
    }

    async #run(
        job: Job,
        workerSignal?: AbortSignal,
        token?: string,
    ): Promise<unknown> {
        const handler = this.#handlers.get(job.name as JobName)
        if (!handler) {
            throw new UnrecoverableError(`No handler for job ${job.name}`)
        }
        const signal = workerSignal
            ? AbortSignal.any([workerSignal, this.#shutdown.signal])
            : this.#shutdown.signal
        const started = Date.now()
        const result = await handler(job as Job<never>, {
            signal,
            ...(token ? { token } : {}),
        })
        this.options.log.debug(
            {
                queue: job.queueName,
                jobName: job.name,
                jobId: job.id,
                durationMs: Date.now() - started,
            },
            "job completed",
        )
        return result
    }

    #onReconnect = () => {
        // Redis may have restarted without its data; upserting is idempotent.
        if (!this.#started || this.#shutdown.signal.aborted) return
        this.#schedulersReady = this.#ensureSchedulers()
    }

    async #ensureSchedulers(): Promise<void> {
        const retryDelay = this.options.retryDelayMs ?? 2_000
        while (!this.#shutdown.signal.aborted) {
            try {
                for (const [name, settings] of this.#settings) {
                    if (settings.globalConcurrency !== undefined) {
                        await this.queue(name).setGlobalConcurrency(
                            settings.globalConcurrency,
                        )
                    }
                }
                for (const schedule of this.#schedules.values()) {
                    await this.queue(
                        JOB_QUEUES[schedule.jobName],
                    ).upsertJobScheduler(
                        schedule.id,
                        schedule.every !== undefined
                            ? { every: schedule.every }
                            : {
                                  pattern: schedule.pattern,
                                  tz: schedule.tz ?? "UTC",
                              },
                        {
                            name: schedule.jobName,
                            data: schedule.data ?? {},
                            // A missed tick is covered by the next one, so no retries.
                            opts: { attempts: 1 },
                        },
                    )
                }
                return
            } catch (error) {
                this.#logError("schedulers", error)
                await new Promise((resolve) => {
                    const timer = setTimeout(resolve, retryDelay)
                    this.#shutdown.signal.addEventListener(
                        "abort",
                        () => {
                            clearTimeout(timer)
                            resolve(undefined)
                        },
                        { once: true },
                    )
                })
            }
        }
    }

    /** Logs Redis errors at most once per interval per source. */
    #logError(source: string, error: unknown) {
        const now = Date.now()
        const last = this.#lastErrorLog.get(source) ?? 0
        if (now - last < ERROR_LOG_INTERVAL_MS) return
        this.#lastErrorLog.set(source, now)
        this.options.log.warn(
            { source, err: error },
            "job infrastructure error",
        )
    }
}
