import assert from "node:assert/strict"
import { test } from "node:test"
import {
    deliveryPolicy,
    IDEMPOTENCY_WINDOW_MS,
    IDEMPOTENCY_WINDOW_PASSED,
} from "../../domain/notifications/emailDelivery.js"
import {
    emailWorld,
    POLICY,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import { replacing } from "../../test/support/testStorage.js"
import { DEFAULT_ATTEMPTS } from "../../infrastructure/queue/jobs.js"
import { createNotification } from "../notifications/createNotification.js"
import {
    reconcileDeliveries,
    STUCK_DELIVERY_AFTER_MS,
} from "./reconcileDeliveries.js"

const MAX_ATTEMPTS = DEFAULT_ATTEMPTS
const RECONCILE_POLICY = deliveryPolicy({
    maxAttempts: MAX_ATTEMPTS,
    stuckAfterMs: STUCK_DELIVERY_AFTER_MS,
})

const NEW_POST = {
    userId: USER_ID,
    target: { type: "new_post" as const, postId: "p1", rssLink: RSS_LINK },
}

/** A delivery nobody touched for a while; its job is still queued, unless `lost`. */
async function stuckDelivery(
    world: Awaited<ReturnType<typeof emailWorld>>,
    { lost = false } = {},
) {
    world.redis.down = lost
    const record = await createNotification(world.notificationDeps, NEW_POST)
    world.redis.down = false
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)
    return record.delivery!.id
}

const sweep = (
    world: Awaited<ReturnType<typeof emailWorld>>,
    options: { stuckAfterMs?: number } = {},
) =>
    reconcileDeliveries(
        {
            emailDeliveries: world.repositories.emailDeliveries,
            emailQueue: world.queue,
            log: world.log,
            now: world.now,
            policy: RECONCILE_POLICY,
        },
        options,
    )

async function claimAndDie(
    world: Awaited<ReturnType<typeof emailWorld>>,
    id: string,
) {
    const deliveries = world.repositories.emailDeliveries
    const row = (await deliveries.findById(id))!
    assert.ok(await deliveries.claim(row, POLICY.claimLeaseMs))
}

test("a pending delivery that lost its job is re-added", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world, { lost: true })
    assert.deepEqual(await world.enqueued(), [])
    assert.deepEqual(await sweep(world), { requeued: 1, failed: 0 })
    assert.deepEqual(await world.enqueued(), [id])
})

test("a pending delivery whose job still waits keeps that one job", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world)
    assert.deepEqual(await sweep(world), { requeued: 1, failed: 0 })
    assert.deepEqual(await world.enqueued(), [id])
})

test("a pending delivery whose job finished without sending it gets a new job", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world)
    await world.queues.work((jobs) =>
        jobs.handle("email.deliver", async () => {}),
    )
    // The finished job keeps its id: only a sweep queues the delivery again.
    await createNotification(world.notificationDeps, NEW_POST)
    assert.deepEqual(await world.enqueued(), [])

    assert.deepEqual(await sweep(world), { requeued: 1, failed: 0 })
    assert.deepEqual(await world.enqueued(), [id])
    await world.sendQueued()
    assert.equal(world.sent.length, 1)
})

test("an email the provider keeps refusing is tried until its last attempt, then never again", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world)
    world.mailer.failures = Infinity

    const runs = await world.sendQueued(RECONCILE_POLICY)

    assert.equal(runs.length, MAX_ATTEMPTS)
    assert.equal(await world.queues.jobs.queue("email").getFailedCount(), 1)
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.match(stored?.lastError ?? "", /provider unavailable/)
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)
    assert.deepEqual(await sweep(world), { requeued: 0, failed: 0 })
    assert.deepEqual(await world.enqueued(), [])
})

test("a delivery whose job is dead-lettered ends failed and is never re-added", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world)
    await world.queues.giveUp("email.deliver")
    // Announcing it again leaves the dead-lettered job as it is.
    await createNotification(world.notificationDeps, NEW_POST)
    assert.deepEqual(await world.enqueued(), [])

    assert.deepEqual(await sweep(world), { requeued: 0, failed: 1 })
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.match(stored?.lastError ?? "", /dead-lettered/)

    world.advance(STUCK_DELIVERY_AFTER_MS + 1)
    assert.deepEqual(await sweep(world), { requeued: 0, failed: 0 })
    assert.deepEqual(await world.enqueued(), [])
})

test("a delivery left mid-send is re-added after its lease, even if its job died of stalling", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world)
    await claimAndDie(world, id)
    // BullMQ failed the job for stalling; the row is still recoverable.
    await world.queues.giveUp("email.deliver")
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)

    assert.deepEqual(await sweep(world), { requeued: 1, failed: 0 })
    assert.deepEqual(await world.enqueued(), [id])
    assert.equal(
        (await world.repositories.emailDeliveries.findById(id))?.status,
        "sending",
    )
})

test("a delivery claimed within its lease is left to the run holding it", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world, { lost: true })
    await claimAndDie(world, id)
    world.advance(2_000)

    assert.deepEqual(await sweep(world, { stuckAfterMs: 1_000 }), {
        requeued: 0,
        failed: 0,
    })
    assert.deepEqual(await world.enqueued(), [])
})

test("a claim older than the idempotency window is failed, not re-sent", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world)
    await claimAndDie(world, id)
    world.advance(IDEMPOTENCY_WINDOW_MS)

    assert.deepEqual(await sweep(world), { requeued: 0, failed: 1 })
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.equal(stored?.lastError, IDEMPOTENCY_WINDOW_PASSED)
})

test("a delivery that used up its attempts is failed even when its job is gone", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world, { lost: true })
    const deliveries = world.repositories.emailDeliveries
    let row = (await deliveries.findById(id))!
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
        const sending = row.markSending(world.now())
        await deliveries.transition(row, sending)
        row = sending.attemptFailed(
            world.now(),
            "provider unavailable",
            { maxAttempts: 100 },
            { lastJobAttempt: false },
        )
        await deliveries.transition(sending, row)
    }
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)

    assert.deepEqual(await sweep(world), { requeued: 0, failed: 1 })
    assert.deepEqual(await world.enqueued(), [])
    const stored = await deliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.match(stored?.lastError ?? "", /attempts/)
})

test("the sweep never overwrites a delivery that was sent after it looked", async () => {
    const world = await emailWorld()
    const id = await stuckDelivery(world)
    const deliveries = world.repositories.emailDeliveries
    await world.queues.giveUp("email.deliver")
    // The worker finishes between the sweep's read and its write.
    const listStuck = deliveries.listStuck.bind(deliveries)
    const racing = replacing(deliveries, {
        async listStuck(input: Parameters<typeof listStuck>[0]) {
            const stale = await listStuck(input)
            for (const row of stale) {
                const sending = row.markSending(world.now())
                await deliveries.transition(row, sending)
                await deliveries.transition(
                    sending,
                    sending.markSent(world.now()),
                )
            }
            return stale
        },
    })
    await reconcileDeliveries({
        emailDeliveries: racing,
        emailQueue: world.queue,
        log: world.log,
        now: world.now,
        policy: RECONCILE_POLICY,
    })
    assert.equal((await deliveries.findById(id))?.status, "sent")
})
