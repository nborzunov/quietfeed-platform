import assert from "node:assert/strict"
import { test } from "node:test"
import {
    deliveryWorld,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import { createNotification } from "../notifications/createNotification.js"
import {
    DEFAULT_DELIVERY_ATTEMPTS,
    reconcileDeliveries,
    STUCK_DELIVERY_AFTER_MS,
} from "./reconcileDeliveries.js"

async function stuckDelivery(world: ReturnType<typeof deliveryWorld>) {
    const record = await createNotification(world.notificationDeps, {
        userId: USER_ID,
        target: { type: "new_post", postId: "p1", rssLink: RSS_LINK },
    })
    world.enqueued.length = 0
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)
    return record.delivery!.id
}

const sweep = (world: ReturnType<typeof deliveryWorld>) =>
    reconcileDeliveries({
        emailDeliveries: world.repositories.emailDeliveries,
        emailQueue: world.queue,
        log: world.log,
        now: world.now,
    })

test("a pending delivery that lost its job is re-added", async () => {
    const world = deliveryWorld()
    const id = await stuckDelivery(world)
    assert.deepEqual(await sweep(world), { requeued: 1 })
    assert.deepEqual(world.enqueued, [
        { deliveryId: id, replaceFinished: true },
    ])
})

test("a delivery whose job is dead-lettered ends failed and is never re-added", async () => {
    const world = deliveryWorld()
    const id = await stuckDelivery(world)
    world.queue.deadLettered.add(id)

    assert.deepEqual(await sweep(world), { requeued: 0 })
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.match(stored?.lastError ?? "", /dead-lettered/)

    world.advance(STUCK_DELIVERY_AFTER_MS + 1)
    assert.deepEqual(await sweep(world), { requeued: 0 })
    assert.deepEqual(world.enqueued, [])
})

test("a delivery left mid-send is re-added, to be re-sent through its idempotency key", async () => {
    const world = deliveryWorld()
    const id = await stuckDelivery(world)
    const deliveries = world.repositories.emailDeliveries
    const pending = (await deliveries.findById(id))!
    assert.equal(
        await deliveries.transition(pending, pending.markSending(world.now())),
        true,
    )
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)

    assert.deepEqual(await sweep(world), { requeued: 1 })
    assert.deepEqual(world.enqueued, [
        { deliveryId: id, replaceFinished: true },
    ])
    assert.equal((await deliveries.findById(id))?.status, "sending")
})

test("a delivery that used up its attempts is failed even when its job is gone", async () => {
    const world = deliveryWorld()
    const id = await stuckDelivery(world)
    const deliveries = world.repositories.emailDeliveries
    let row = (await deliveries.findById(id))!
    for (let i = 0; i < DEFAULT_DELIVERY_ATTEMPTS; i++) {
        const sending = row.markSending(world.now())
        await deliveries.transition(row, sending)
        row = sending.markRetrying(world.now(), "provider unavailable")
        await deliveries.transition(sending, row)
    }
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)

    assert.deepEqual(await sweep(world), { requeued: 0 })
    assert.deepEqual(world.enqueued, [])
    const stored = await deliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.match(stored?.lastError ?? "", /attempts/)
})

test("the sweep never overwrites a delivery that was sent after it looked", async () => {
    const world = deliveryWorld()
    const id = await stuckDelivery(world)
    const deliveries = world.repositories.emailDeliveries
    world.queue.deadLettered.add(id)
    // The worker finishes between the sweep's read and its write.
    const listStuck = deliveries.listStuck.bind(deliveries)
    const racing = {
        ...deliveries,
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
    }
    await reconcileDeliveries({
        emailDeliveries: racing,
        emailQueue: world.queue,
        log: world.log,
        now: world.now,
    })
    assert.equal((await deliveries.findById(id))?.status, "sent")
})
