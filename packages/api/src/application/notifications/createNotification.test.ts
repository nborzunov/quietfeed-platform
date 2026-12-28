import assert from "node:assert/strict"
import { test } from "node:test"
import {
    emailWorld,
    POLICY,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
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
    const world = await emailWorld()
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
        unreadSequence: 1,
    })
    assert.deepEqual(await world.enqueued(), [record.delivery.id])
})

test("creating the same notification twice keeps one row, one delivery and one set of events", async () => {
    const world = await emailWorld()
    const first = await createNotification(world.notificationDeps, newPost)
    const second = await createNotification(world.notificationDeps, newPost)

    assert.equal(second.created, false)
    assert.equal(second.notification.id, first.notification.id)
    assert.equal(second.delivery?.id, first.delivery?.id)
    assert.equal(
        (await world.repositories.notifications.countUnread(USER_ID))
            .unreadCount,
        1,
    )
    assert.equal(world.events.published.length, 2)
    // Announced twice, queued once.
    assert.deepEqual(await world.enqueued(), [first.delivery!.id])
})

test("no delivery is created while the channels do not allow email", async () => {
    for (const options of [{ emailEnabled: false }, { notifyEmail: false }]) {
        const world = await emailWorld(options)
        const record = await createNotification(world.notificationDeps, newPost)
        assert.equal(record.created, true)
        assert.equal(record.delivery, null)
        assert.deepEqual(await world.enqueued(), [])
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
    const world = await emailWorld()
    const record = await createNotification(world.notificationDeps, digest)
    assert.deepEqual(record.delivery?.target, {
        kind: "digest",
        digestId: "d1",
    })

    const quiet = await emailWorld({ digestEmail: false })
    assert.equal(
        (await createNotification(quiet.notificationDeps, digest)).delivery,
        null,
    )
})

test("Redis being down after commit loses nothing: the reconciler sends the email once", async () => {
    const world = await emailWorld()
    world.redis.down = true
    world.events.close()

    const record = await createNotification(world.notificationDeps, newPost)
    assert.equal(record.created, true)
    assert.deepEqual(await world.enqueued(), [])
    assert.ok(
        world.logs.some((entry) => entry.message === "email enqueue failed"),
    )

    world.redis.down = false
    world.advance(5 * 60 * 1000)
    const sweep = await reconcileDeliveries({
        ...world.notificationDeps,
        policy: POLICY,
    })
    assert.equal(sweep.requeued, 1)
    assert.deepEqual(await world.enqueued(), [record.delivery!.id])

    // The job sends it; a second sweep finds nothing pending.
    await world.sendQueued()
    assert.equal(world.sent.length, 1)
    world.advance(5 * 60 * 1000)
    assert.equal(
        (
            await reconcileDeliveries({
                ...world.notificationDeps,
                policy: POLICY,
            })
        ).requeued,
        0,
    )
})

test("a caller's transaction rolls back the notification and its delivery together", async () => {
    const world = await emailWorld()
    await assert.rejects(
        world.repositories.transaction(async () => {
            await recordNotification(world.notificationDeps, newPost)
            throw new Error("digest insert failed")
        }),
        /digest insert failed/,
    )
    assert.equal(
        (await world.repositories.notifications.countUnread(USER_ID))
            .unreadCount,
        0,
    )
    assert.deepEqual(
        await world.repositories.emailDeliveries.listStuck({
            olderThan: new Date("2100-01-01"),
            limit: 10,
        }),
        [],
    )
})

test("record then announce lets a caller commit first", async () => {
    const world = await emailWorld()
    const record = await world.repositories.transaction(() =>
        recordNotification(world.notificationDeps, newPost),
    )
    assert.equal(world.events.published.length, 0)
    assert.deepEqual(await world.enqueued(), [])
    await announceNotification(world.notificationDeps, record)
    assert.equal(world.events.published.length, 2)
    assert.equal((await world.enqueued()).length, 1)
})
