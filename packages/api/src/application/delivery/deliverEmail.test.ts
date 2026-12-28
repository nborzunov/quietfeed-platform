import assert from "node:assert/strict"
import { test } from "node:test"
import { messages as m } from "../../infrastructure/i18n/en.js"
import {
    IDEMPOTENCY_WINDOW_PASSED,
    IDEMPOTENCY_WINDOW_MS,
} from "../../domain/notifications/emailDelivery.js"
import {
    deliveryWorld,
    POLICY,
    RSS_LINK,
    USER_ID,
} from "../../test/support/deliveryFixtures.js"
import { replacing } from "../../test/support/testStorage.js"
import { createNotification } from "../notifications/createNotification.js"
import { deliverEmail } from "./deliverEmail.js"

async function pendingNewPost(
    world: Awaited<ReturnType<typeof deliveryWorld>>,
) {
    const record = await createNotification(world.notificationDeps, {
        userId: USER_ID,
        target: { type: "new_post", postId: "p1", rssLink: RSS_LINK },
    })
    assert.ok(record.delivery)
    return record.delivery.id
}

const run = (
    world: Awaited<ReturnType<typeof deliveryWorld>>,
    deliveryId: string,
    attempt = 1,
) => deliverEmail(world.deliverDeps, { deliveryId, attempt })

test("a delivery is sent once in the shared layout with List-Unsubscribe headers", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)

    assert.equal(await run(world, id), "sent")
    assert.equal(await run(world, id), "already-done")
    assert.equal(world.sent.length, 1)

    const email = world.sent[0]!
    assert.equal(email.to, "reader@example.com")
    assert.equal(email.subject, "New Post p1")
    assert.equal(email.idempotencyKey, `email-delivery/${id}`)
    assert.equal(
        email.headers["List-Unsubscribe-Post"],
        "List-Unsubscribe=One-Click",
    )
    const oneClick =
        /^<(https:\/\/api\.example\/unsubscribe\/one-click\?token=[^>]+)>$/.exec(
            email.headers["List-Unsubscribe"]!,
        )
    assert.ok(oneClick, email.headers["List-Unsubscribe"])
    const token = new URL(oneClick[1]!).searchParams.get("token")!
    assert.deepEqual(
        { ...world.tokens.verify(token), issuedAt: undefined },
        {
            purpose: "source_email",
            userId: USER_ID,
            rssLink: RSS_LINK,
            issuedAt: undefined,
        },
    )
    assert.match(email.html, /<p>Post p1<\/p>/)
    assert.ok(email.html.includes(m.footer.stopSourceEmails))
    assert.ok(email.html.includes(m.footer.manageNotifications))
    assert.match(
        email.html,
        /https:\/\/reader\.example\/settings\?tab=notifications/,
    )
    assert.match(email.text, /^Post p1\n/)
    assert.match(
        email.text,
        new RegExp(
            `${m.footer.stopSourceEmails}: https://reader\\.example/unsubscribe\\?token=`,
        ),
    )

    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "sent")
    assert.equal(stored?.attempts, 0, "no attempt failed")
})

test("global Email off at send time: nothing is sent and no saved choice changes", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    const settings = await world.repositories.notificationSettings.find(USER_ID)
    await world.repositories.notificationSettings.save(
        settings!.changeChannels({ email: false }),
    )

    assert.equal(await run(world, id), "skipped")
    assert.equal(world.sent.length, 0)
    assert.equal(
        (await world.repositories.emailDeliveries.findById(id))?.status,
        "skipped",
    )
    const after = await world.repositories.notificationSettings.find(USER_ID)
    assert.equal(after?.emailEnabled, false)
    assert.equal(after?.digest.email, true)
    const subscription = await world.repositories.subscriptions.find(
        USER_ID,
        RSS_LINK,
    )
    assert.deepEqual(subscription?.notifyPreference, {
        notify: true,
        email: true,
        push: false,
    })
})

test("unchecking the Source's Email or unsubscribing before sending skips the email", async () => {
    const unchecked = await deliveryWorld()
    const first = await pendingNewPost(unchecked)
    await unchecked.repositories.subscriptions.saveNotify(USER_ID, RSS_LINK, {
        notify: true,
        email: false,
    })
    assert.equal(await run(unchecked, first), "skipped")

    const removed = await deliveryWorld()
    const second = await pendingNewPost(removed)
    await removed.repositories.subscriptions.delete(USER_ID, RSS_LINK)
    assert.equal(await run(removed, second), "skipped")
    assert.equal(unchecked.sent.length + removed.sent.length, 0)
})

test("a send failure is recorded and rethrown for retry; the last attempt marks it failed", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    world.mailer.failures = 3

    await assert.rejects(run(world, id, 1), /provider unavailable/)
    let stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "pending")
    assert.equal(stored?.attempts, 1)
    assert.equal(stored?.lastError, "provider unavailable")

    await assert.rejects(run(world, id, 2))
    await assert.rejects(run(world, id, 3))
    stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.equal(stored?.attempts, 3)
    assert.equal(world.sent.length, 0)
})

test("a retry after a failure sends once", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    world.mailer.failures = 1
    await assert.rejects(run(world, id, 1))
    assert.equal(await run(world, id, 2), "sent")
    assert.equal(world.sent.length, 1)
})

test("a kind without a template fails visibly instead of retrying", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    world.deliverDeps.templates = {}
    assert.equal(await run(world, id), "failed")
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.equal(stored?.lastError, "No email template for new_post")
})

test("a Digest email uses the Digest template and the Stop digest emails link", async () => {
    const world = await deliveryWorld()
    const record = await createNotification(world.notificationDeps, {
        userId: USER_ID,
        target: {
            type: "digest",
            digestId: "d1",
            postCount: 2,
            titles: ["a", "b"],
        },
    })
    assert.equal(await run(world, record.delivery!.id), "sent")
    const email = world.sent[0]!
    assert.equal(email.subject, "Digest d1")
    assert.ok(email.html.includes(m.footer.stopDigestEmails))
    const token = new URL(
        email.headers["List-Unsubscribe"]!.slice(1, -1),
    ).searchParams.get("token")!
    assert.equal(world.tokens.verify(token).purpose, "digest_email")
})

test("a template returning nothing skips the delivery", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    world.deliverDeps.templates = { new_post: { render: async () => null } }
    assert.equal(await run(world, id), "skipped")
    assert.equal(world.sent.length, 0)
})

test("an unknown delivery id is ignored", async () => {
    const world = await deliveryWorld()
    assert.equal(await run(world, "nope"), "missing")
})

test("any failure on the last attempt dead-letters the delivery, not only a send failure", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    const notifications = world.deliverDeps.notifications
    world.deliverDeps.notifications = replacing(notifications, {
        async findById() {
            throw new Error("database unavailable")
        },
    })

    await assert.rejects(run(world, id, 1), /database unavailable/)
    let stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "pending", "an early attempt stays retryable")

    await assert.rejects(run(world, id, 3), /database unavailable/)
    stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.equal(stored?.lastError, "database unavailable")
    assert.equal(world.sent.length, 0)
})

test("an email sent but not recorded is re-sent through the same idempotency key", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    const deliveries = world.deliverDeps.emailDeliveries
    world.deliverDeps.emailDeliveries = replacing(deliveries, {
        async transition(from, to) {
            if (to.status === "sent") throw new Error("database unavailable")
            return deliveries.transition(from, to)
        },
    })
    await assert.rejects(run(world, id, 1), /database unavailable/)
    assert.equal(
        (await deliveries.findById(id))?.status,
        "sending",
        "the result is unknown, so the claim stays",
    )

    world.deliverDeps.emailDeliveries = deliveries
    world.advance(POLICY.claimLeaseMs)
    assert.equal(await run(world, id, 2), "sent")
    // The provider drops the second request by its idempotency key: one email.
    assert.deepEqual(
        world.sent.map((email) => email.idempotencyKey),
        [`email-delivery/${id}`, `email-delivery/${id}`],
    )
    const stored = await deliveries.findById(id)
    assert.equal(stored?.status, "sent")
    assert.equal(stored?.attempts, 0, "neither attempt failed")
})

test("a delivery whose attempts are used up fails without sending, even on a fresh job", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    world.mailer.failures = 3
    for (const attempt of [1, 2, 3])
        await assert.rejects(run(world, id, attempt))
    // A new job (say the reconciler re-added it) starts again at attempt 1.
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.equal(await run(world, id, 1), "already-done")
    assert.equal(world.sent.length, 0)
})

test("a pending delivery that already used its attempts on the row fails on a fresh job", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    const deliveries = world.repositories.emailDeliveries
    let row = (await deliveries.findById(id))!
    for (let i = 0; i < 3; i++) {
        const sending = row.markSending(world.now())
        await deliveries.transition(row, sending)
        row = sending.attemptFailed(
            world.now(),
            "provider unavailable",
            { maxAttempts: 10 },
            { lastJobAttempt: false },
        )
        await deliveries.transition(sending, row)
    }
    assert.equal(row.status, "pending")
    assert.equal(await run(world, id, 1), "failed")
    assert.equal(world.sent.length, 0)
    assert.equal((await deliveries.findById(id))?.status, "failed")
})

test("a worker never overwrites a status another run set while it was sending", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    const deliveries = world.repositories.emailDeliveries
    const send = world.deliverDeps.mailer.sendEmail
    world.deliverDeps.mailer = {
        async sendEmail(email) {
            await send(email)
            // Meanwhile another run (or the reconciler) finished the delivery.
            const current = (await deliveries.findById(id))!
            await deliveries.transition(
                current,
                current.markFailed(world.now(), "failed elsewhere"),
            )
        },
    }
    assert.equal(await run(world, id, 1), "already-done")
    assert.equal((await deliveries.findById(id))?.status, "failed")
})

test("two runs of one delivery at the same time send one email", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    const outcomes = await Promise.all([run(world, id), run(world, id)])
    assert.deepEqual(outcomes.sort(), ["in-progress", "sent"])
    assert.equal(world.sent.length, 1)
})

/** Claims the delivery as a run that then dies would. */
async function claimAndDie(
    world: Awaited<ReturnType<typeof deliveryWorld>>,
    id: string,
) {
    const deliveries = world.repositories.emailDeliveries
    const row = (await deliveries.findById(id))!
    assert.ok(await deliveries.claim(row, POLICY.claimLeaseMs))
}

test("a crash on the last attempt does not lose the email: it is re-sent through the key", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    world.mailer.failures = 2
    await assert.rejects(run(world, id, 1))
    await assert.rejects(run(world, id, 2))
    await claimAndDie(world, id)
    world.advance(POLICY.claimLeaseMs)

    // A fresh job (the sweep re-added it) re-sends regardless of the budget.
    assert.equal(await run(world, id, 1), "sent")
    assert.equal(world.sent.length, 1)
    assert.equal(world.sent[0]!.idempotencyKey, `email-delivery/${id}`)
})

test("a delivery another run claimed within its lease is left to that run", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    await claimAndDie(world, id)
    world.advance(POLICY.claimLeaseMs - 1)

    assert.equal(await run(world, id, 1), "in-progress")
    assert.equal(world.sent.length, 0)
    assert.equal(
        (await world.repositories.emailDeliveries.findById(id))?.status,
        "sending",
    )
})

test("a claim older than the provider's idempotency window is failed, not re-sent", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    await claimAndDie(world, id)
    world.advance(IDEMPOTENCY_WINDOW_MS)

    assert.equal(await run(world, id, 1), "failed")
    assert.equal(world.sent.length, 0)
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.status, "failed")
    assert.equal(stored?.lastError, IDEMPOTENCY_WINDOW_PASSED)
})

test("a delivery never handed to the provider may still be sent after the window", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    world.advance(IDEMPOTENCY_WINDOW_MS)
    assert.equal(await run(world, id, 1), "sent")
})

test("a claim inside its lease survives another instance whose clock runs ahead", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    await claimAndDie(world, id)
    world.advance(1_000)
    // Another instance's clock is ten minutes fast: by its own clock the lease ran out.
    const skewed = {
        ...world.deliverDeps,
        now: () => new Date(world.now().getTime() + 10 * 60_000),
    }
    assert.equal(
        await deliverEmail(skewed, { deliveryId: id, attempt: 1 }),
        "in-progress",
    )
    assert.equal(world.sent.length, 0)
    assert.equal(
        (await world.repositories.emailDeliveries.findById(id))?.status,
        "sending",
    )
})

test("a claim past the idempotency window fails even when this clock still sees it held", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    world.advance(IDEMPOTENCY_WINDOW_MS + 5 * 60_000)
    await claimAndDie(world, id)
    // By the store's clock the lease has run out; this instance runs 90 s behind.
    world.advance(2 * POLICY.claimLeaseMs)
    const behind = {
        ...world.deliverDeps,
        now: () => new Date(world.now().getTime() - 90_000),
    }
    assert.equal(
        await deliverEmail(behind, { deliveryId: id, attempt: 1 }),
        "failed",
    )
    assert.equal(world.sent.length, 0)
    const stored = await world.repositories.emailDeliveries.findById(id)
    assert.equal(stored?.lastError, IDEMPOTENCY_WINDOW_PASSED)
})

test("past the window, a run never fails a delivery another run is sending under a live lease", async () => {
    const world = await deliveryWorld()
    const id = await pendingNewPost(world)
    // Never handed to the mailer: it may be sent at any age.
    world.advance(IDEMPOTENCY_WINDOW_MS + 60_000)
    const send = world.deliverDeps.mailer.sendEmail
    let secondRun: string | undefined
    world.deliverDeps.mailer = {
        async sendEmail(email) {
            // Instance B runs while A holds the claim and is sending.
            secondRun = await deliverEmail(world.deliverDeps, {
                deliveryId: id,
                attempt: 1,
            })
            await send(email)
        },
    }
    assert.equal(await run(world, id, 1), "sent")
    assert.equal(secondRun, "in-progress")
    assert.equal(world.sent.length, 1)
    assert.equal(
        (await world.repositories.emailDeliveries.findById(id))?.status,
        "sent",
    )
})
