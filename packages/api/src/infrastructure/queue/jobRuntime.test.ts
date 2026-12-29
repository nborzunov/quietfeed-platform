import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import type { Redis } from "ioredis"
import {
    skipWithoutDocker,
    startRedisContainer,
    type RedisContainer,
} from "../../test/support/redisContainer.js"
import {
    closeRedisConnection,
    createRedisConnection,
} from "../redis/redisConnection.js"
import {
    JobRuntime,
    type JobLog,
    type JobRuntimeOptions,
} from "./jobRuntime.js"
import { deterministicJobId } from "./jobs.js"

type Entry = {
    level: string
    details: Record<string, unknown>
    message: string
}

function memoryLog(entries: Entry[]): JobLog {
    const write = (level: string) => (details: object, message: string) =>
        entries.push({
            level,
            details: details as Record<string, unknown>,
            message,
        })
    return {
        debug: write("debug"),
        info: write("info"),
        warn: write("warn"),
        error: write("error"),
    }
}

async function eventually(
    check: () => void | Promise<void>,
    timeoutMs = 10_000,
) {
    const deadline = Date.now() + timeoutMs
    for (;;) {
        try {
            await check()
            return
        } catch (error) {
            if (Date.now() > deadline) throw error
            await sleep(50)
        }
    }
}

describe("job runtime", { skip: skipWithoutDocker() }, () => {
    let redis: RedisContainer
    const connections: Redis[] = []
    const runtimes: JobRuntime[] = []

    function runtime(
        prefix: string,
        entries: Entry[] = [],
        onFailure?: JobRuntimeOptions["onFailure"],
    ): JobRuntime {
        const producer = createRedisConnection(redis.url, "producer")
        const worker = createRedisConnection(redis.url, "worker")
        connections.push(producer, worker)
        const jobs = new JobRuntime({
            producer,
            worker,
            prefix,
            log: memoryLog(entries),
            retryDelayMs: 100,
            onFailure,
        })
        runtimes.push(jobs)
        return jobs
    }

    before(async () => {
        redis = await startRedisContainer()
    })

    after(async () => {
        await Promise.all(runtimes.map((jobs) => jobs.close()))
        await Promise.all(connections.map(closeRedisConnection))
        redis?.remove()
    })

    test("a schedule registered by two instances runs each tick exactly once", async () => {
        const prefix = `t-${randomUUID()}`
        const runs: string[] = []
        for (const _ of [0, 1]) {
            const jobs = runtime(prefix)
            jobs.configureQueue("crawl", { globalConcurrency: 1 })
            jobs.handle("crawl.run", async (job) => {
                runs.push(String(job.id))
            })
            jobs.schedule({ id: "crawl.run", jobName: "crawl.run", every: 300 })
            jobs.start()
        }

        await eventually(() => assert.ok(runs.length >= 5))
        assert.equal(new Set(runs).size, runs.length, `duplicates in ${runs}`)
    })

    test("a job that fails every attempt is dead-lettered, logged and counted", async () => {
        const prefix = `t-${randomUUID()}`
        const entries: Entry[] = []
        const reports: [string, boolean][] = []
        const jobs = runtime(prefix, entries, (_error, job, deadLettered) => {
            reports.push([job, deadLettered])
        })
        let attempts = 0
        jobs.handle("email.deliver", async () => {
            attempts += 1
            throw new Error("provider down")
        })
        jobs.start()

        await jobs.enqueue("email.deliver", { id: "n1" }, { attempts: 2 })

        // BullMQ stores the failure in Redis before the worker emits `failed`,
        // and the counts are read on another connection: the count can reach 1
        // before the dead-letter log is written. Wait for both.
        await eventually(async () => {
            assert.deepEqual(await jobs.deadLetterCounts(), {
                crawl: 0,
                digest: 0,
                email: 1,
                push: 0,
                images: 0,
                reconcile: 0,
                history: 0,
                search: 0,
                imports: 0,
                notices: 0,
                articles: 0,
            })
            const failures = entries.filter(
                (entry) => entry.details.queue === "email",
            )
            assert.deepEqual(
                failures.map((entry) => [
                    entry.level,
                    entry.message,
                    entry.details.deadLettered,
                ]),
                [
                    ["warn", "job attempt failed", false],
                    ["error", "job dead-lettered", true],
                ],
            )
        }, 20_000)
        assert.equal(attempts, 2)
        assert.deepEqual(reports, [
            ["email.deliver", false],
            ["email.deliver", true],
        ])
        const failures = entries.filter(
            (entry) => entry.details.queue === "email",
        )
        assert.equal(failures[1]?.details.jobName, "email.deliver")
    })

    test("adding the same work twice keeps one job", async () => {
        const jobs = runtime(`t-${randomUUID()}`)
        const jobId = deterministicJobId("image.archive", "post-1")
        const first = await jobs.enqueue(
            "image.archive",
            { postId: "post-1" },
            { jobId },
        )
        const second = await jobs.enqueue(
            "image.archive",
            { postId: "post-1" },
            { jobId },
        )
        assert.equal(first.id, second.id)
        assert.equal(await jobs.queue("images").count(), 1)
    })

    test("closing signals the active job and waits for it to finish", async () => {
        const jobs = runtime(`t-${randomUUID()}`)
        let started = false
        let finished = false
        jobs.handle("image.backfill", async (_job, { signal }) => {
            started = true
            while (!signal.aborted) await sleep(20)
            await sleep(100)
            finished = true
        })
        jobs.start()
        await jobs.enqueue("image.backfill", {})
        await eventually(() => assert.ok(started))

        await jobs.close()

        assert.ok(finished)
    })

    test("schedulers registered while Redis is down are stored once it returns", async () => {
        const prefix = `t-${randomUUID()}`
        await redis.stop()
        const runs: string[] = []
        const jobs = runtime(prefix)
        jobs.handle("digest.tick", async (job) => {
            runs.push(String(job.id))
        })
        jobs.schedule({ id: "digest.tick", jobName: "digest.tick", every: 300 })
        jobs.start()
        await sleep(500)
        await redis.start()

        await jobs.schedulersReady()
        await eventually(() => assert.ok(runs.length >= 2), 20_000)
    })
})
