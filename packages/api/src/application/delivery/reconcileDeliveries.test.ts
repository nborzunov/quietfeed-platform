import assert from "node:assert/strict"
import { test } from "node:test"
import {
    deliveryPolicy,
    IDEMPOTENCY_WINDOW_MS,
    IDEMPOTENCY_WINDOW_PASSED,
} from "../../domain/notifications/emailDelivery.js"
import {
    deliveryWorld,
    POLICY,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import { replacing } from "../../test/support/testStorage.js"
import { createNotification } from "../notifications/createNotification.js"
import {
    reconcileDeliveries,
    STUCK_DELIVERY_AFTER_MS,
} from "./reconcileDeliveries.js"

const MAX_ATTEMPTS = 5
const RECONCILE_POLICY = deliveryPolicy({
    maxAttempts: MAX_ATTEMPTS,
    stuckAfterMs: STUCK_DELIVERY_AFTER_MS,
})

async function stuckDelivery(world: Awaited<ReturnType<typeof deliveryWorld>>) {
    const record = await createNotification(world.notificationDeps, {
        userId: USER_ID,
        target: { type: "new_post", postId: "p1", rssLink: RSS_LINK },
    })
    world.enqueued.length = 0
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)
    return record.delivery!.id
}

const sweep = (
    world: Awaited<ReturnType<typeof deliveryWorld>>,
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
    world: Awaited<ReturnType<typeof deliveryWorld>>,
    id: string,
) {
    const deliveries = world.repositories.emailDeliveries
    const row = (await deliveries.findById(id))!
    assert.ok(await deliveries.claim(row, POLICY.claimLeaseMs))
}

test("a pending delivery that lost its job is re-added", async () => {
    const world = await deliveryWorld()
    const id = await stuckDelivery(world)
    assert.deepEqual(await sweep(world), { requeued: 1, failed: 0 })
    assert.deepEqual(world.enqueued, [
        { deliveryId: id, replaceFinished: true, replaceFailed: false },
    ])
})

test("a delivery whose job is dead-lettered ends failed and is never re-added", async () => {
    const world = await deliveryWorld()
    const id = await stuckDelivery(world)
    world.queue.deadLettered.add(id)

    assert.deepEqual(await sweep(world), { requeued: 0, failed: 1 })
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.match(stored?.lastError ?? "", /dead-lettered/)

    world.advance(STUCK_DELIVERY_AFTER_MS + 1)
    assert.deepEqual(await sweep(world), { requeued: 0, failed: 0 })
    assert.deepEqual(world.enqueued, [])
})

test("a delivery left mid-send is re-added after its lease, even if its job died of stalling", async () => {
    const world = await deliveryWorld()
    const id = await stuckDelivery(world)
    await claimAndDie(world, id)
    // BullMQ failed the job for stalling; the row is still recoverable.
    world.queue.deadLettered.add(id)
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)

    assert.deepEqual(await sweep(world), { requeued: 1, failed: 0 })
    assert.deepEqual(world.enqueued, [
        { deliveryId: id, replaceFinished: true, replaceFailed: true },
    ])
    assert.equal(
        (await world.repositories.emailDeliveries.findById(id))?.status,
        "sending",
    )
})

test("a delivery claimed within its lease is left to the run holding it", async () => {
    const world = await deliveryWorld()
    const id = await stuckDelivery(world)
    await claimAndDie(world, id)
    world.advance(2_000)

    assert.deepEqual(await sweep(world, { stuckAfterMs: 1_000 }), {
        requeued: 0,
        failed: 0,
    })
    assert.deepEqual(world.enqueued, [])
})

test("a claim older than the idempotency window is failed, not re-sent", async () => {
    const world = await deliveryWorld()
    const id = await stuckDelivery(world)
    await claimAndDie(world, id)
    world.advance(IDEMPOTENCY_WINDOW_MS)

    assert.deepEqual(await sweep(world), { requeued: 0, failed: 1 })
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.equal(stored?.lastError, IDEMPOTENCY_WINDOW_PASSED)
})

test("a delivery that used up its attempts is failed even when its job is gone", async () => {
    const world = await deliveryWorld()
    const id = await stuckDelivery(world)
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
    assert.deepEqual(world.enqueued, [])
    const stored = await deliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.match(stored?.lastError ?? "", /attempts/)
})

test("the sweep never overwrites a delivery that was sent after it looked", async () => {
    const world = await deliveryWorld()
    const id = await stuckDelivery(world)
    const deliveries = world.repositories.emailDeliveries
    world.queue.deadLettered.add(id)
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
