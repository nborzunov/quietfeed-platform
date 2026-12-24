import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import Fastify, { type FastifyInstance } from "fastify"
import fp from "fastify-plugin"
import type { Redis } from "ioredis"
import { recordNotification } from "../../application/notifications/createNotification.js"
import {
    deliveryWorld,
    RSS_LINK,
    TEST_SECRET,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import {
    skipWithoutDocker,
    startRedisContainer,
    type RedisContainer,
} from "../../test/support/redisContainer.js"
import { deliveryPolicy } from "../../domain/notifications/emailDelivery.js"
import { JobRuntime } from "../queue/jobRuntime.js"
import { DEFAULT_ATTEMPTS } from "../queue/jobs.js"
import {
    closeRedisConnection,
    createRedisConnection,
} from "../redis/redisConnection.js"
import {
    bullmqEmailDeliveryQueue,
    emailDeliveryJobId,
} from "./bullmqEmailQueue.js"
import { deliveryPlugin } from "./deliveryPlugin.js"

const quietLog = {
    debug() {},
    info() {},
    warn() {},
    error() {},
}

async function eventually(
    check: () => void | Promise<void>,
    timeoutMs = 15_000,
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

describe("email delivery on BullMQ", { skip: skipWithoutDocker() }, () => {
    let redis: RedisContainer
    const connections: Redis[] = []
    const apps: FastifyInstance[] = []

    function runtime(prefix: string): JobRuntime {
        const producer = createRedisConnection(redis.url, "producer")
        const worker = createRedisConnection(redis.url, "worker")
        connections.push(producer, worker)
        return new JobRuntime({
            producer,
            worker,
            prefix,
            log: quietLog,
            retryDelayMs: 100,
        })
    }

    /** One API instance: shared repositories, its own job runtime on a shared Redis prefix. */
    async function instance(
        world: Awaited<ReturnType<typeof deliveryWorld>>,
        prefix: string,
        options: { reconcileEveryMs?: number } = {},
    ) {
        const app = Fastify({ logger: false })
        const jobs = runtime(prefix)
        await app.register(
            fp(
                async (scope) => {
                    scope.decorate("repositories", world.repositories as never)
                    scope.decorate(
                        "transaction",
                        world.repositories.transaction,
                    )
                },
                { name: "repositories" },
            ),
        )
        await app.register(
            fp(
                async (scope) => {
                    scope.decorate("events", world.events)
                },
                { name: "events" },
            ),
        )
        await app.register(
            fp(
                async (scope) => {
                    scope.decorate("jobs", jobs)
                    scope.addHook("onReady", async () => jobs.start())
                    scope.addHook("onClose", async () => jobs.close())
                },
                { name: "jobs" },
            ),
        )
        await app.register(
            deliveryPlugin({
                mailer: world.mailer,
                templates: world.deliverDeps.templates,
                webOrigin: "https://reader.example",
                sessionSecret: TEST_SECRET,
                reconcileEveryMs: options.reconcileEveryMs ?? 60 * 60 * 1000,
                stuckAfterMs: 0,
                policy: deliveryPolicy({
                    maxAttempts: DEFAULT_ATTEMPTS,
                    stuckAfterMs: 2 * 60 * 1000,
                }),
            }),
        )
        await app.ready()
        apps.push(app)
        return app
    }

    before(async () => {
        redis = await startRedisContainer()
    })

    after(async () => {
        await Promise.all(apps.map((app) => app.close()))
        await Promise.all(connections.map(closeRedisConnection))
        redis?.remove()
    })

    test("enqueueing one delivery twice from two instances sends one email", async () => {
        const prefix = `t-${randomUUID()}`
        const world = await deliveryWorld()
        const first = await instance(world, prefix)
        const second = await instance(world, prefix)

        const record = await first.notify.create({
            userId: USER_ID,
            target: { type: "new_post", postId: "p1", rssLink: RSS_LINK },
        })
        const deliveryId = record.delivery!.id
        await bullmqEmailDeliveryQueue(second.jobs).enqueue(deliveryId)
        await second.notify.announce(record)

        await eventually(async () => {
            const stored =
                await world.repositories.emailDeliveries.findById(deliveryId)
            assert.equal(stored?.status, "sent")
        })
        await sleep(500)
        assert.equal(world.sent.length, 1)
        assert.equal(
            world.sent[0]!.idempotencyKey,
            `email-delivery/${deliveryId}`,
        )
    })

    test("a crash between commit and enqueue is repaired by the reconciler sweep, once", async () => {
        const prefix = `t-${randomUUID()}`
        const world = await deliveryWorld()
        // Committed without its after-commit effects, as if the process died there.
        const record = await world.repositories.transaction(() =>
            recordNotification(world.notificationDeps, {
                userId: USER_ID,
                target: { type: "new_post", postId: "p1", rssLink: RSS_LINK },
            }),
        )
        assert.equal(world.sent.length, 0)

        // Two instances both run the scheduled sweep.
        await instance(world, prefix, { reconcileEveryMs: 200 })
        await instance(world, prefix, { reconcileEveryMs: 200 })

        await eventually(async () => {
            const stored = await world.repositories.emailDeliveries.findById(
                record.delivery!.id,
            )
            assert.equal(stored?.status, "sent")
        })
        await sleep(1_000)
        assert.equal(world.sent.length, 1)
    })

    test("a finished job's ID is re-added only when the sweep asks to replace it", async () => {
        const prefix = `t-${randomUUID()}`
        const jobs = runtime(prefix)
        const runs: string[] = []
        jobs.handle<{ deliveryId: string }>("email.deliver", async (job) => {
            runs.push(job.data.deliveryId)
        })
        jobs.start()
        const queue = bullmqEmailDeliveryQueue(jobs)

        await queue.enqueue("d1")
        await eventually(() => assert.equal(runs.length, 1))
        await queue.enqueue("d1")
        await sleep(300)
        assert.equal(runs.length, 1, "a duplicate add is dropped")

        await queue.enqueue("d1", { replaceFinished: true })
        await eventually(() => assert.equal(runs.length, 2))
        assert.equal(emailDeliveryJobId("d1"), "email.deliver|d1")
        await jobs.close()
    })
    test("the sweep never re-adds a dead-lettered job", async () => {
        const prefix = `t-${randomUUID()}`
        const jobs = runtime(prefix)
        let runs = 0
        jobs.handle<{ deliveryId: string }>("email.deliver", async () => {
            runs++
            throw new Error("always fails")
        })
        jobs.start()
        const queue = bullmqEmailDeliveryQueue(jobs)

        await jobs.enqueue(
            "email.deliver",
            { deliveryId: "d1" },
            { jobId: emailDeliveryJobId("d1"), attempts: 1 },
        )
        await eventually(async () => {
            const job = await jobs
                .queue("email")
                .getJob(emailDeliveryJobId("d1"))
            assert.equal(await job?.getState(), "failed")
        })
        assert.equal(
            await queue.enqueue("d1", { replaceFinished: true }),
            "dead-lettered",
        )
        await sleep(300)
        assert.equal(runs, 1)

        // A `sending` delivery whose job BullMQ failed (it stalled) replaces it.
        assert.equal(
            await queue.enqueue("d1", {
                replaceFinished: true,
                replaceFailed: true,
            }),
            "queued",
        )
        await eventually(() => assert.equal(runs, 2))
        await jobs.close()
    })
})
