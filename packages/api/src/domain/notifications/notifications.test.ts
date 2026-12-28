import assert from "node:assert/strict"
import { test } from "node:test"
import { Subscription } from "../subscriptions/subscription.js"
import {
    deliveryPolicy,
    EmailDelivery,
    IDEMPOTENCY_WINDOW_MS,
    InvalidEmailDelivery,
    usedUpReason,
} from "./emailDelivery.js"
import {
    InvalidNotification,
    Notification,
    notificationDedupeKey,
} from "./notification.js"
import {
    InvalidNotificationSettings,
    NotificationSettings,
} from "./notificationSettings.js"

const at = new Date("2026-11-23T12:00:00.000Z")

test("a burst Notification rejects fewer than four Posts", () => {
    assert.throws(
        () =>
            new Notification({
                id: "n",
                userId: "u",
                target: {
                    type: "new_posts_burst",
                    rssLink: "s",
                    postIds: ["a", "b", "c"],
                },
                createdAt: at,
            }),
        InvalidNotification,
    )
})

test("dedupe keys: one per Post, one per Digest, one per crawl burst", () => {
    assert.equal(
        notificationDedupeKey({ type: "new_post", postId: "p1", rssLink: "s" }),
        "new_post:p1",
    )
    assert.equal(
        notificationDedupeKey({
            type: "digest",
            digestId: "d1",
            postCount: 1,
            titles: [],
        }),
        "digest:d1",
    )
    // Order of the Posts in a burst does not matter.
    const burst = (postIds: string[]) =>
        notificationDedupeKey({
            type: "new_posts_burst",
            rssLink: "s",
            postIds,
        })
    assert.equal(burst(["d", "b", "c", "a"]), burst(["a", "b", "c", "d"]))
    assert.equal(burst(["d", "b", "c", "a"]), "new_posts_burst:a")
})

test("opening a Post reads only its new_post notification; reading is idempotent", () => {
    const post = new Notification({
        id: "n1",
        userId: "u",
        target: { type: "new_post", postId: "p1", rssLink: "s" },
        createdAt: at,
    })
    const burst = new Notification({
        id: "n2",
        userId: "u",
        target: {
            type: "new_posts_burst",
            rssLink: "s",
            postIds: ["p1", "p2", "p3", "p4"],
        },
        createdAt: at,
    })
    assert.equal(post.isReadByOpeningPost("p1"), true)
    assert.equal(post.isReadByOpeningPost("p2"), false)
    assert.equal(burst.isReadByOpeningPost("p1"), false)
    const read = post.markRead(at)
    assert.equal(read.read, true)
    assert.equal(read.markRead(new Date(+at + 1)).readAt, at)
})

test("turning Notify on preselects the enabled global channels", () => {
    const off = new Subscription({ userId: "u", rssLink: "s" })
    assert.deepEqual(off.notifyPreference, {
        notify: false,
        email: false,
        push: false,
    })
    const both = { email: true, push: true }
    const turnedOn = (channels: typeof both, change = {}) =>
        off.changeNotify({ notify: true, ...change }, channels).notifyPreference
    assert.deepEqual(turnedOn(both), { notify: true, email: true, push: true })
    assert.deepEqual(turnedOn({ email: true, push: false }), {
        notify: true,
        email: true,
        push: false,
    })
    assert.deepEqual(turnedOn({ email: false, push: true }), {
        notify: true,
        email: false,
        push: true,
    })
    // An explicit choice wins for its channel only.
    assert.deepEqual(turnedOn(both, { email: false }), {
        notify: true,
        email: false,
        push: true,
    })
    assert.deepEqual(turnedOn(both, { push: false }), {
        notify: true,
        email: true,
        push: false,
    })
    // Turning off keeps the saved choices.
    const on = off.changeNotify({ notify: true }, both)
    assert.deepEqual(
        on.changeNotify({ notify: false }, both).notifyPreference,
        {
            notify: false,
            email: true,
            push: true,
        },
    )
    // Already on: changing nothing else never re-preselects.
    const masked = on.changeNotify({ email: false, push: false }, both)
    assert.deepEqual(
        masked.changeNotify({ notify: true }, both).notifyPreference,
        { notify: true, email: false, push: false },
    )
})

test("global Push masks per-item choices without changing them, apart from Email", () => {
    const subscription = new Subscription({
        userId: "u",
        rssLink: "s",
        notify: true,
        notifyPush: true,
    })
    assert.equal(subscription.pushesNotifications(true), true)
    assert.equal(subscription.pushesNotifications(false), false)
    assert.equal(subscription.emailsNotifications(true), false)
    assert.equal(
        subscription
            .changeNotify({ notify: false }, { email: true, push: true })
            .pushesNotifications(true),
        false,
    )

    const settings = NotificationSettings.defaults("u").changeDigest({
        enabled: true,
        push: true,
    })
    // Push starts off: a browser has to allow it first.
    assert.equal(settings.pushEnabled, false)
    assert.equal(settings.pushesDigests, false)
    const on = settings.changeChannels({ push: true })
    assert.deepEqual(
        [on.pushesDigests, on.emailEnabled, on.emailsDigests],
        [true, true, false],
    )
    const off = on.changeChannels({ push: false })
    assert.deepEqual([off.pushesDigests, off.digest.push], [false, true])
    assert.equal(on.changeDigest({ enabled: false }).pushesDigests, false)
})

test("global Email masks per-item choices without changing them", () => {
    const subscription = new Subscription({
        userId: "u",
        rssLink: "s",
        notify: true,
        notifyEmail: true,
    })
    assert.equal(subscription.emailsNotifications(true), true)
    assert.equal(subscription.emailsNotifications(false), false)
    assert.equal(subscription.notifyEmail, true)

    const settings = NotificationSettings.defaults("u").changeDigest({
        enabled: true,
        email: true,
    })
    assert.equal(settings.emailsDigests, true)
    const off = settings.changeChannels({ email: false })
    assert.equal(off.emailsDigests, false)
    assert.equal(off.digest.email, true)
    const back = off.changeChannels({ email: true })
    assert.equal(back.emailsDigests, true)
})

test("notification settings defaults and validation", () => {
    const settings = NotificationSettings.defaults("u")
    assert.equal(settings.timezone, null)
    assert.equal(settings.effectiveTimezone, "UTC")
    assert.equal(settings.emailEnabled, true)
    assert.deepEqual(
        { ...settings.digest },
        {
            enabled: false,
            frequency: "daily",
            weekday: 5,
            time: "12:00",
            email: false,
            push: false,
        },
    )
    assert.equal(
        settings.changeDigest({ time: "08:30" }).digest.minuteOfDay,
        510,
    )
    assert.equal(
        settings.changeTimezone("America/New_York").effectiveTimezone,
        "America/New_York",
    )
    assert.throws(
        () => settings.changeTimezone("Mars/Base"),
        InvalidNotificationSettings,
    )
    assert.throws(
        () => settings.changeDigest({ time: "24:00" }),
        InvalidNotificationSettings,
    )
    assert.throws(
        () => settings.changeDigest({ weekday: 8 as never }),
        InvalidNotificationSettings,
    )
    assert.throws(
        () => settings.changeDigest({ frequency: "hourly" as never }),
        InvalidNotificationSettings,
    )
    // Undefined fields in a partial change keep saved values.
    assert.equal(
        settings.changeDigest({ time: undefined }).digest.time,
        "12:00",
    )
})

test("email deliveries move from pending to a final state", () => {
    const delivery = new EmailDelivery({
        id: "e1",
        userId: "u",
        target: { kind: "notification", notificationId: "n1" },
        createdAt: at,
    })
    assert.equal(delivery.status, "pending")
    const policy = deliveryPolicy({ maxAttempts: 2, stuckAfterMs: 120_000 })
    assert.deepEqual(policy, {
        maxAttempts: 2,
        sendTimeoutMs: 30_000,
        claimLeaseMs: 60_000,
    })
    // A short stuck threshold shrinks the send timeout and lease with it.
    assert.equal(
        deliveryPolicy({ maxAttempts: 2, stuckAfterMs: 3_000 }).claimLeaseMs,
        3_000,
    )
    assert.equal(delivery.survivesDeadLetter, false)
    assert.equal(delivery.markSending(at).survivesDeadLetter, true)
    const later = (ms: number) => new Date(at.getTime() + ms)
    assert.deepEqual(delivery.next(at, policy), { kind: "claim" })
    const sending = delivery.markSending(at)
    assert.deepEqual(
        [sending.status, sending.attempts, sending.done],
        ["sending", 0, false],
    )
    // Held for its lease; then a dead run's claim is taken over.
    assert.deepEqual(sending.next(later(59_999), policy), { kind: "held" })
    assert.deepEqual(sending.next(later(60_000), policy), { kind: "claim" })
    // Past the window a used key forbids a re-send; a never-sent one does not.
    assert.equal(
        sending.pastIdempotencyWindow(later(IDEMPOTENCY_WINDOW_MS)),
        true,
    )
    assert.equal(
        sending.pastIdempotencyWindow(later(IDEMPOTENCY_WINDOW_MS - 1)),
        false,
    )
    assert.equal(
        delivery.pastIdempotencyWindow(later(IDEMPOTENCY_WINDOW_MS)),
        false,
    )
    assert.throws(
        () => sending.markSent(at).markSending(at),
        InvalidEmailDelivery,
    )
    const tried = sending.attemptFailed(
        at,
        "timeout",
        { maxAttempts: 2 },
        { lastJobAttempt: false },
    )
    assert.deepEqual(
        [tried.status, tried.attempts, tried.done, tried.lastError],
        ["pending", 1, false, "timeout"],
    )
    const usedUp = tried
        .markSending(at)
        .attemptFailed(
            at,
            "timeout",
            { maxAttempts: 2 },
            { lastJobAttempt: false },
        )
    assert.equal(usedUp.status, "failed")
    assert.equal(
        sending.attemptFailed(
            at,
            "x",
            { maxAttempts: 9 },
            { lastJobAttempt: true },
        ).status,
        "failed",
    )
    assert.deepEqual(
        new EmailDelivery({ ...tried, attempts: 2 }).next(
            later(60_000),
            policy,
        ),
        { kind: "fail", reason: usedUpReason(2) },
    )
    assert.equal(tried.markSent(at).status, "sent")
    assert.equal(tried.markSent(at).lastError, undefined)
    assert.equal(tried.markSkipped(at).status, "skipped")
    assert.equal(tried.markFailed(at, "bounced").status, "failed")
})
