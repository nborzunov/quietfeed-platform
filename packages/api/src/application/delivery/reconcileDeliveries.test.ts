import assert from "node:assert/strict"
import { test } from "node:test"
import {
    deliveryWorld,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import { createNotification } from "../notifications/createNotification.js"
import {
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

test("a delivery left mid-send is dead-lettered instead of sent again", async () => {
    const world = deliveryWorld()
    const record = await createNotification(world.notificationDeps, {
        userId: USER_ID,
        target: { type: "new_post", postId: "p1", rssLink: RSS_LINK },
    })
    const id = record.delivery!.id
    world.enqueued.length = 0
    const pending = await world.repositories.emailDeliveries.findById(id)
    assert.equal(
        await world.repositories.emailDeliveries.claim(
            pending!.markSending(world.now()),
        ),
        true,
    )
    world.advance(STUCK_DELIVERY_AFTER_MS + 1)

    assert.deepEqual(await sweep(world), { requeued: 0 })
    assert.deepEqual(world.enqueued, [])
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.match(stored?.lastError ?? "", /outcome unknown/i)
})
