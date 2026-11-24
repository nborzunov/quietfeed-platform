import assert from "node:assert/strict"
import { test } from "node:test"
import {
    deliveryWorld,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import { deliverEmail } from "../delivery/deliverEmail.js"
import { reconcileDeliveries } from "../delivery/reconcileDeliveries.js"
import {
    announceNotification,
    createNotification,
    recordNotification,
} from "./createNotification.js"

const newPost = {
    userId: USER_ID,
    target: { type: "new_post" as const, postId: "p1", rssLink: RSS_LINK },
}

test("creating a notification stores it with its delivery, then announces and enqueues", async () => {
    const world = deliveryWorld()
    const record = await createNotification(world.notificationDeps, newPost)

    assert.equal(record.created, true)
    assert.ok(record.delivery)
    assert.deepEqual(record.delivery.target, {
        kind: "notification",
        notificationId: record.notification.id,
    })
    assert.deepEqual(
        world.events.published.map((event) => event.name),
        ["notification.created", "unread.changed"],
    )
    assert.deepEqual(world.events.published[1]!.payload, {
        userId: USER_ID,
        kind: "notifications",
        unreadCount: 1,
    })
    assert.deepEqual(world.enqueued, [
        {
            deliveryId: record.delivery.id,
            replaceFinished: false,
            replaceFailed: false,
        },
    ])
})

test("creating the same notification twice keeps one row, one delivery and one set of events", async () => {
    const world = deliveryWorld()
    const first = await createNotification(world.notificationDeps, newPost)
    const second = await createNotification(world.notificationDeps, newPost)

    assert.equal(second.created, false)
    assert.equal(second.notification.id, first.notification.id)
    assert.equal(second.delivery?.id, first.delivery?.id)
    assert.equal(await world.repositories.notifications.countUnread(USER_ID), 1)
    assert.equal(world.events.published.length, 2)
})

test("no delivery is created while the channels do not allow email", async () => {
    for (const options of [{ emailEnabled: false }, { notifyEmail: false }]) {
        const world = deliveryWorld(options)
        const record = await createNotification(world.notificationDeps, newPost)
        assert.equal(record.created, true)
        assert.equal(record.delivery, null)
        assert.deepEqual(world.enqueued, [])
        assert.equal(world.events.published.length, 2)
    }
})

test("a Digest notification gets one delivery for its Digest, governed by Digest Email", async () => {
    const digest = {
        userId: USER_ID,
        target: {
            type: "digest" as const,
            digestId: "d1",
            postCount: 4,
            titles: ["a", "b", "c"],
        },
    }
    const world = deliveryWorld()
    const record = await createNotification(world.notificationDeps, digest)
    assert.deepEqual(record.delivery?.target, {
        kind: "digest",
        digestId: "d1",
    })

    const quiet = deliveryWorld({ digestEmail: false })
    assert.equal(
        (await createNotification(quiet.notificationDeps, digest)).delivery,
        null,
    )
})

test("Redis being down after commit loses nothing: the reconciler sends the email once", async () => {
    const world = deliveryWorld()
    world.queue.down = true
    world.events.close()

    const record = await createNotification(world.notificationDeps, newPost)
    assert.equal(record.created, true)
    assert.deepEqual(world.enqueued, [])
    assert.ok(
        world.logs.some((entry) => entry.message === "email enqueue failed"),
    )

    world.queue.down = false
    world.advance(5 * 60 * 1000)
    const sweep = await reconcileDeliveries({
        ...world.notificationDeps,
        maxAttempts: 5,
        claimLeaseMs: 60_000,
    })
    assert.equal(sweep.requeued, 1)
    assert.deepEqual(world.enqueued, [
        {
            deliveryId: record.delivery!.id,
            replaceFinished: true,
            replaceFailed: false,
        },
    ])

    // The queue runs the job; a second sweep finds nothing pending.
    for (const { deliveryId } of world.enqueued)
        await deliverEmail(world.deliverDeps, {
            deliveryId,
            attempt: 1,
            maxAttempts: 5,
        })
    assert.equal(world.sent.length, 1)
    world.advance(5 * 60 * 1000)
    assert.equal(
        (
            await reconcileDeliveries({
                ...world.notificationDeps,
                maxAttempts: 5,
                claimLeaseMs: 60_000,
            })
        ).requeued,
        0,
    )
})

test("a caller's transaction rolls back the notification and its delivery together", async () => {
    const world = deliveryWorld()
    await assert.rejects(
        world.repositories.transaction(async () => {
            await recordNotification(world.notificationDeps, newPost)
            throw new Error("digest insert failed")
        }),
        /digest insert failed/,
    )
    assert.equal(await world.repositories.notifications.countUnread(USER_ID), 0)
    assert.deepEqual(
        await world.repositories.emailDeliveries.listStuck({
            olderThan: new Date("2100-01-01"),
            limit: 10,
        }),
        [],
    )
})

test("record then announce lets a caller commit first", async () => {
    const world = deliveryWorld()
    const record = await world.repositories.transaction(() =>
        recordNotification(world.notificationDeps, newPost),
    )
    assert.equal(world.events.published.length, 0)
    assert.deepEqual(world.enqueued, [])
    await announceNotification(world.notificationDeps, record)
    assert.equal(world.events.published.length, 2)
    assert.equal(world.enqueued.length, 1)
})
