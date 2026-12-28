import assert from "node:assert/strict"
import { generateVAPIDKeys } from "web-push"
import { test } from "node:test"
import { Post } from "../../domain/posts/post.js"
import type { NotificationTarget } from "../../domain/notifications/notification.js"
import { PUSH_KEEP_MS } from "../../domain/push/pushChannel.js"
import { messages as m } from "../../infrastructure/i18n/en.js"
import { pushMessages } from "../../infrastructure/push/pushMessages.js"
import {
    bullmqPushQueue,
    registerPushJobs,
} from "../../infrastructure/push/pushJobs.js"
import { webPushSender } from "../../infrastructure/push/webPushSender.js"
import {
    deliveryWorld,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import {
    testBrowser,
    testPushDevice,
} from "../../test/support/testPushDevice.js"
import { testQueues, withOutages } from "../../test/support/testQueues.js"
import { createNotification } from "../notifications/createNotification.js"

const NEW_POST: NotificationTarget = {
    type: "new_post",
    postId: "p1",
    rssLink: RSS_LINK,
}

/**
 * A reader with Push on everywhere and two browsers, "laptop" and "phone", on
 * the real push queue; the push services answer 201 unless told otherwise.
 */
async function pushWorld() {
    const queues = await testQueues()
    const { queue, redis } = withOutages(bullmqPushQueue(queues.jobs))
    const world = await deliveryWorld({ pushQueue: queue })
    const { repositories } = world
    const settings = await repositories.notificationSettings.find(USER_ID)
    await repositories.notificationSettings.save(
        settings!.changeChannels({ push: true }).changeDigest({ push: true }),
    )
    await repositories.subscriptions.saveNotify(USER_ID, RSS_LINK, {
        push: true,
    })
    const browsers = { laptop: testBrowser(), phone: testBrowser() }
    for (const id of ["laptop", "phone"] as const)
        await repositories.pushDevices.save(
            testPushDevice({ id, userId: USER_ID, keys: browsers[id].keys }),
        )

    /** Each browser's push service: the statuses it answers with, the last one for good. */
    const answers: Record<string, number[]> = {}
    const received: { device: string; message: unknown }[] = []
    const deps = {
        ...repositories,
        now: world.now,
        messages: pushMessages(repositories),
        sender: webPushSender({
            keys: { ...generateVAPIDKeys(), subject: "https://reader.example" },
            log: { warn() {} },
            fetch: async (input, init) => {
                const device = new URL(String(input)).pathname.slice(1)
                const left = answers[device] ?? [201]
                const status = left.length > 1 ? left.shift()! : left[0]!
                if (status === 201)
                    received.push({
                        device,
                        message: browsers[device as "laptop"].read(
                            init!.body as Uint8Array,
                        ),
                    })
                return new Response(null, { status })
            },
        }),
    }
    return {
        ...world,
        redis,
        answers,
        received,
        notify: (target: NotificationTarget) =>
            createNotification(world.notificationDeps, {
                userId: USER_ID,
                target,
            }),
        /** Runs every queued push, retries included; the outcomes, sorted. */
        async send() {
            const runs = await queues.work((jobs) =>
                registerPushJobs(jobs, deps),
            )
            return runs
                .map(({ result }) =>
                    result
                        ? (result as { outcome: string }).outcome
                        : "failed attempt",
                )
                .sort()
        },
        devices: async () =>
            (await repositories.pushDevices.listByUser(USER_ID))
                .map(({ id }) => id)
                .sort(),
    }
}

test("a new Post is pushed once to each of the reader's browsers", async () => {
    const world = await pushWorld()
    const { notification } = await world.notify(NEW_POST)
    // The same news again, as a crawl's retry brings it.
    await world.notify(NEW_POST)
    assert.deepEqual(await world.send(), ["sent", "sent"])
    const message = {
        title: "Example Feed",
        body: "First Post",
        url: `/?source=${encodeURIComponent(RSS_LINK)}&post=p1`,
        notificationId: notification.id,
    }
    assert.deepEqual(
        world.received.toSorted((a, b) => (a.device < b.device ? -1 : 1)),
        [
            { device: "laptop", message },
            { device: "phone", message },
        ],
    )
})

test("a burst and a Digest say how many Posts there are and open them", async () => {
    const world = await pushWorld()
    await world.repositories.pushDevices.delete(USER_ID, "phone")
    const shown = async (target: NotificationTarget) => {
        world.received.length = 0
        await world.notify(target)
        await world.send()
        const { notificationId: _id, ...message } = world.received[0]!
            .message as { notificationId: string }
        return message
    }
    assert.deepEqual(
        await shown({
            type: "new_posts_burst",
            rssLink: RSS_LINK,
            postIds: ["p1", "p2", "p3", "p4"],
        }),
        {
            title: m.push.newPosts("Example Feed", 4),
            body: "",
            url: `/?source=${encodeURIComponent(RSS_LINK)}&unread=1`,
        },
    )
    assert.deepEqual(
        await shown({
            type: "digest",
            digestId: "d1",
            postCount: 34,
            titles: ["First Post", "Second Post", "Third Post"],
        }),
        {
            title: m.push.digest("daily", 34),
            body: "First Post\nSecond Post\nThird Post",
            url: "/digests/d1",
        },
    )
})

test("a very long title still fits in a push", async () => {
    const world = await pushWorld()
    await world.repositories.posts.saveAll([
        new Post({
            id: "long",
            rssLink: RSS_LINK,
            title: "🦉 long ".repeat(2000),
            link: "https://example.com/long",
            content: "",
            contentSnippet: "",
            summary: "",
        }),
    ])
    await world.notify({ ...NEW_POST, postId: "long" })
    assert.deepEqual(await world.send(), ["sent", "sent"])
    const { body } = world.received[0]!.message as { body: string }
    assert.ok(body.startsWith("🦉 long 🦉") && body.endsWith("…"))
    assert.ok(Buffer.byteLength(JSON.stringify(world.received[0])) < 3000)
})

for (const status of [404, 410])
    test(`a browser its push service answers ${status} for is removed`, async () => {
        const world = await pushWorld()
        world.answers.phone = [status]
        await world.notify(NEW_POST)
        assert.deepEqual(await world.send(), ["gone", "sent"])
        assert.deepEqual(await world.devices(), ["laptop"])
    })

test("a push service that is busy is tried again; one that refuses is not", async () => {
    const world = await pushWorld()
    world.answers.laptop = [503, 429, 201]
    world.answers.phone = [413]
    await world.notify(NEW_POST)
    assert.deepEqual(await world.send(), [
        "failed attempt",
        "failed attempt",
        "refused",
        "sent",
    ])
    assert.deepEqual(await world.devices(), ["laptop", "phone"])
})

test("what changed while a push waited stops it", async (t) => {
    type World = Awaited<ReturnType<typeof pushWorld>>
    const changes: Record<string, (world: World, id: string) => unknown> = {
        "Push turned off": async ({ repositories }) => {
            const settings =
                await repositories.notificationSettings.find(USER_ID)
            await repositories.notificationSettings.save(
                settings!.changeChannels({ push: false }),
            )
        },
        "Push unchecked for the Source": ({ repositories }) =>
            repositories.subscriptions.saveNotify(USER_ID, RSS_LINK, {
                push: false,
            }),
        unsubscribed: ({ repositories }) =>
            repositories.subscriptions.delete(USER_ID, RSS_LINK),
        "the notification was read": ({ repositories, now }, id) =>
            repositories.notifications.markRead(USER_ID, id, now()),
        "a day went by": ({ advance }) => advance(PUSH_KEEP_MS),
        "the browsers were removed": async ({ repositories }) => {
            await repositories.pushDevices.delete(USER_ID, "laptop")
            await repositories.pushDevices.delete(USER_ID, "phone")
        },
    }
    for (const [name, change] of Object.entries(changes))
        await t.test(name, async () => {
            const world = await pushWorld()
            const { notification } = await world.notify(NEW_POST)
            await change(world, notification.id)
            assert.deepEqual(await world.send(), ["skipped", "skipped"])
            assert.deepEqual(world.received, [])
        })
})

test("nothing is queued while Push is off, and turning it on later sends nothing old", async () => {
    const world = await pushWorld()
    const settings = await world.repositories.notificationSettings.find(USER_ID)
    await world.repositories.notificationSettings.save(
        settings!.changeChannels({ push: false }),
    )
    await world.notify(NEW_POST)
    await world.repositories.notificationSettings.save(settings!)
    assert.deepEqual(await world.send(), [])
})

test("without Redis the notification is still made", async () => {
    const world = await pushWorld()
    world.redis.down = true
    const { created } = await world.notify(NEW_POST)
    assert.equal(created, true)
    assert.deepEqual(await world.send(), [])
})

test("a browser that is gone gets no more pushes, and can still come back", async () => {
    const world = await pushWorld()
    world.answers.phone = [410]
    await world.notify(NEW_POST)
    await world.send()
    const { pushDevices } = world.repositories
    assert.deepEqual(
        (await pushDevices.listGoneByUser(USER_ID)).map(({ id }) => id),
        ["phone"],
    )
    assert.equal(await pushDevices.find("phone"), null)
    assert.deepEqual(
        (await pushDevices.listByUsers([USER_ID])).map(({ id }) => id),
        ["laptop"],
    )
})
