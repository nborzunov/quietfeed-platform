import assert from "node:assert/strict"
import { test } from "node:test"
import type { DeliveryLog } from "../delivery/deliveryDeps.js"
import {
    announceNotification,
    recordNotification,
    type NotificationDeps,
} from "../notifications/createNotification.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import {
    NotificationSettings,
    type DigestScheduleChange,
} from "../../domain/notifications/notificationSettings.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { User } from "../../domain/users/user.js"
import { bullmqEmailDeliveryQueue } from "../../infrastructure/delivery/bullmqEmailQueue.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { waitingEmails } from "../../test/support/deliveryFixtures.js"
import { testQueues } from "../../test/support/testQueues.js"
import { testStorage } from "../../test/support/testStorage.js"
import { runDigestTick, type DigestGenerationDeps } from "./generateDigests.js"

const FEED = "https://example.com/feed.xml"
const OTHER = "https://other.example/feed.xml"
const at = (iso: string) => new Date(iso)

function post(id: string, rssLink: string, discoveredAt?: string): Post {
    return new Post({
        id,
        rssLink,
        title: `Title ${id}`,
        link: `https://example.com/${id}`,
        publishedAt: new Date("2026-11-20T00:00:00.000Z"),
        content: "",
        contentSnippet: "",
        summary: "",
        discoveredAt: discoveredAt ? at(discoveredAt) : undefined,
    })
}

/**
 * Users on daily 12:00 UTC Digests, subscribed to FEED since 2026-11-01, with the
 * real notification recorder.
 */
async function world(
    options: {
        posts?: Post[]
        subscriptions?: Subscription[]
        digest?: DigestScheduleChange
        emailEnabled?: boolean
        now?: string
    } = {},
) {
    let clock = at(options.now ?? "2026-11-23T12:05:00Z")
    const settings = NotificationSettings.defaults("u1")
        .changeTimezone("UTC")
        .changeChannels({ email: options.emailEnabled ?? true })
        .changeDigest({ enabled: true, time: "12:00", ...options.digest })
    const now = () => clock
    const repositories = await testStorage(
        {
            users: [
                new User({
                    id: "u1",
                    email: "u1@example.com",
                    createdAt: clock,
                }),
            ],
            notificationSettings: [settings],
            sources: [
                new Source({
                    rssLink: FEED,
                    title: "Feed",
                    lastFetchAt: clock,
                }),
                new Source({
                    rssLink: OTHER,
                    title: "Other",
                    lastFetchAt: clock,
                }),
            ],
            subscriptions: options.subscriptions ?? [
                new Subscription({
                    userId: "u1",
                    rssLink: FEED,
                    subscribedAt: at("2026-11-01T00:00:00Z"),
                }),
            ],
            posts: options.posts ?? [],
        },
        now,
    )
    const events = new MemoryEventBus<EventPayloads>()
    const queues = await testQueues()
    const logs: string[] = []
    const log: DeliveryLog = {
        info: (_details, message) => logs.push(message),
        warn: (_details, message) => logs.push(message),
    }
    const notificationDeps: NotificationDeps = {
        ...repositories,
        events,
        emailQueue: bullmqEmailDeliveryQueue(queues.jobs),
        pushQueue: featuresOff.pushQueue,
        log,
        now,
    }
    let ids = 0
    const deps: DigestGenerationDeps = {
        ...repositories,
        notify: {
            record: (input) => recordNotification(notificationDeps, input),
            announce: (record) =>
                announceNotification(notificationDeps, record),
        },
        log,
        now,
        newId: () => `digest-${++ids}`,
    }
    return {
        deps,
        repositories,
        events,
        enqueued: () => waitingEmails(queues),
        logs,
        setNow(iso: string) {
            clock = at(iso)
        },
        async notifications() {
            return (
                await repositories.notifications.listByUser("u1", { limit: 50 })
            ).items
        },
        async digests() {
            return (await repositories.digests.listByUser("u1", { limit: 50 }))
                .items
        },
    }
}

test("the first Digest covers the previous full day, newest Posts first, with a notification", async () => {
    const w = await world({
        posts: [
            post("before", FEED, "2026-11-22T11:59:00Z"),
            post("a", FEED, "2026-11-22T12:00:00Z"),
            post("b", FEED, "2026-11-23T08:00:00Z"),
            post("c", FEED, "2026-11-23T09:00:00Z"),
            post("d", FEED, "2026-11-23T11:00:00Z"),
            post("after", FEED, "2026-11-23T12:00:00Z"),
        ],
    })
    const result = await runDigestTick(w.deps)
    assert.equal(result.created, 1)

    const [summary] = await w.digests()
    assert.ok(summary)
    assert.deepEqual(summary.periodStart, at("2026-11-22T12:00:00Z"))
    assert.deepEqual(summary.periodEnd, at("2026-11-23T12:00:00Z"))
    assert.equal(summary.frequency, "daily")
    const digest = await w.repositories.digests.findById("u1", summary.id)
    assert.deepEqual(
        digest?.posts.map((ref) => ref.postId),
        ["d", "c", "b", "a"],
    )

    const [notification] = await w.notifications()
    assert.deepEqual(notification?.target, {
        type: "digest",
        digestId: summary.id,
        postCount: 4,
        titles: ["Title d", "Title c", "Title b"],
    })
    assert.deepEqual(
        w.events.published.map((event) => event.name),
        ["notification.created", "unread.changed"],
    )
})

test("an empty period creates nothing: no Digest, notification, email or event", async () => {
    const w = await world({
        posts: [post("old", FEED, "2026-11-20T00:00:00Z")],
    })
    assert.equal((await runDigestTick(w.deps)).created, 0)
    assert.deepEqual(await w.digests(), [])
    assert.deepEqual(await w.notifications(), [])
    assert.deepEqual(await w.enqueued(), [])
    assert.deepEqual(w.events.published, [])
})

test("an empty period is queried once until the next delivery time moves its end", async () => {
    const w = await world({
        posts: [post("old", FEED, "2026-11-20T00:00:00Z")],
    })
    let queries = 0
    const listDiscoveredWhileSubscribed =
        w.deps.posts.listDiscoveredWhileSubscribed.bind(w.deps.posts)
    const deps: DigestGenerationDeps = {
        ...w.deps,
        emptyPeriods: new Map(),
        posts: {
            listDiscoveredWhileSubscribed: (...args) => {
                queries++
                return listDiscoveredWhileSubscribed(...args)
            },
        },
    }
    await runDigestTick(deps)
    await runDigestTick(deps)
    assert.equal(queries, 1)

    w.setNow("2026-11-24T12:05:00Z")
    await runDigestTick(deps)
    assert.equal(queries, 2)
})

test("only Posts discovered while subscribed: not before subscribing, not after unsubscribing", async () => {
    const w = await world({
        subscriptions: [
            new Subscription({
                userId: "u1",
                rssLink: FEED,
                subscribedAt: at("2026-11-23T06:00:00Z"),
            }),
            new Subscription({
                userId: "u1",
                rssLink: OTHER,
                subscribedAt: at("2026-11-01T00:00:00Z"),
                removedAt: at("2026-11-23T06:00:00Z"),
            }),
        ],
        posts: [
            post("feed-early", FEED, "2026-11-23T05:00:00Z"),
            post("feed-late", FEED, "2026-11-23T07:00:00Z"),
            post("other-early", OTHER, "2026-11-23T05:00:00Z"),
            post("other-late", OTHER, "2026-11-23T07:00:00Z"),
            post("unknown-discovery", FEED),
        ],
    })
    await runDigestTick(w.deps)
    const [summary] = await w.digests()
    const digest = await w.repositories.digests.findById("u1", summary!.id)
    assert.deepEqual(
        digest?.posts.map((ref) => ref.postId),
        ["feed-late", "other-early"],
    )
})

test("each Digest is created once; the next starts where it ended, so no Post is dropped", async () => {
    const w = await world({
        posts: [
            post("a", FEED, "2026-11-23T10:00:00Z"),
            // Discovered after the delivery time, before the Digest was built.
            post("b", FEED, "2026-11-23T12:01:00Z"),
        ],
    })
    await runDigestTick(w.deps)
    w.setNow("2026-11-23T12:06:00Z")
    assert.equal((await runDigestTick(w.deps)).created, 0)
    assert.equal((await w.digests()).length, 1)

    w.setNow("2026-11-24T12:02:00Z")
    await runDigestTick(w.deps)
    const [second, first] = await w.digests()
    assert.deepEqual(second?.periodStart, first?.periodEnd)
    const digest = await w.repositories.digests.findById("u1", second!.id)
    assert.deepEqual(
        digest?.posts.map((ref) => ref.postId),
        ["b"],
    )
    assert.equal((await w.notifications()).length, 2)
})

test("concurrent ticks create one Digest and one notification", async () => {
    const w = await world({ posts: [post("a", FEED, "2026-11-23T10:00:00Z")] })
    const results = await Promise.all([
        runDigestTick(w.deps),
        runDigestTick(w.deps),
    ])
    assert.equal(results[0].created + results[1].created, 1)
    assert.equal((await w.digests()).length, 1)
    assert.equal((await w.notifications()).length, 1)
})

test("after an outage the next tick builds one Digest for the whole gap", async () => {
    const w = await world({
        posts: [
            post("a", FEED, "2026-11-20T10:00:00Z"),
            post("b", FEED, "2026-11-21T10:00:00Z"),
            post("c", FEED, "2026-11-23T10:00:00Z"),
        ],
        now: "2026-11-20T12:05:00Z",
    })
    await runDigestTick(w.deps)
    // The scheduler stopped for three days.
    w.setNow("2026-11-23T15:30:00Z")
    await runDigestTick(w.deps)
    const [latest] = await w.digests()
    assert.deepEqual(latest?.periodStart, at("2026-11-20T12:00:00Z"))
    assert.deepEqual(latest?.periodEnd, at("2026-11-23T12:00:00Z"))
    assert.equal(latest?.postCount, 2)
})

test("Digest email only when Digest Email is checked and global Email is on", async () => {
    const both = await world({
        posts: [post("a", FEED, "2026-11-23T10:00:00Z")],
        digest: { email: true },
    })
    await runDigestTick(both.deps)
    assert.equal((await both.enqueued()).length, 1)
    const summary = (await both.digests())[0]!
    const delivery = await both.repositories.emailDeliveries.findByTarget({
        kind: "digest",
        digestId: summary.id,
    })
    assert.equal(delivery?.status, "pending")

    const globalOff = await world({
        posts: [post("a", FEED, "2026-11-23T10:00:00Z")],
        digest: { email: true },
        emailEnabled: false,
    })
    await runDigestTick(globalOff.deps)
    assert.deepEqual(await globalOff.enqueued(), [])
    assert.equal((await globalOff.notifications()).length, 1)

    const digestOff = await world({
        posts: [post("a", FEED, "2026-11-23T10:00:00Z")],
        digest: { email: false },
    })
    await runDigestTick(digestOff.deps)
    assert.deepEqual(await digestOff.enqueued(), [])
})

test("weekly Digests are built on the chosen weekday only", async () => {
    const w = await world({
        posts: [post("a", FEED, "2026-11-23T10:00:00Z")],
        digest: { frequency: "weekly", weekday: 5 },
        now: "2026-11-26T12:05:00Z",
    })
    // Thursday: the latest Friday delivery (Nov 20) has an empty previous week.
    await runDigestTick(w.deps)
    assert.deepEqual(await w.digests(), [])
    w.setNow("2026-11-27T12:05:00Z")
    await runDigestTick(w.deps)
    const [summary] = await w.digests()
    assert.equal(summary?.frequency, "weekly")
    assert.deepEqual(summary?.periodStart, at("2026-11-20T12:00:00Z"))
    assert.deepEqual(summary?.periodEnd, at("2026-11-27T12:00:00Z"))
})

test("a failing user does not stop the tick for others", async () => {
    const w = await world({ posts: [post("a", FEED, "2026-11-23T10:00:00Z")] })
    const broken = NotificationSettings.defaults("ghost").changeDigest({
        enabled: true,
    })
    const listDigestCandidates = async () => [
        { settings: broken, latestPeriodEnd: null },
        ...(await w.repositories.notificationSettings.listDigestCandidates()),
    ]
    const result = await runDigestTick({
        ...w.deps,
        notificationSettings: { listDigestCandidates },
        posts: {
            async listDiscoveredWhileSubscribed(userId, period) {
                if (userId === "ghost") throw new Error("database hiccup")
                return w.repositories.posts.listDiscoveredWhileSubscribed(
                    userId,
                    period,
                )
            },
        },
    })
    assert.deepEqual(result, { created: 1, failed: 1 })
    assert.ok(w.logs.includes("digest generation failed"))
})

test("a Post whose crawl commits after the empty check still makes that period's Digest", async () => {
    const w = await world({
        posts: [post("old", FEED, "2026-11-20T00:00:00Z")],
    })
    const deps: DigestGenerationDeps = { ...w.deps, emptyPeriods: new Map() }
    assert.equal((await runDigestTick(deps)).created, 0)

    // A crawl that started before 12:00 commits its Post a few minutes late:
    // storage stamps it with the start of the crawl's transaction.
    w.setNow("2026-11-23T11:59:00Z")
    await w.repositories.posts.saveAll([
        post("late", FEED, "2026-11-23T11:59:00Z"),
    ])
    w.setNow("2026-11-23T12:30:00Z")
    assert.equal((await runDigestTick(deps)).created, 1)
    const [summary] = await w.digests()
    assert.deepEqual(summary?.periodEnd, at("2026-11-23T12:00:00Z"))
})

test("an empty period stops being checked again once late commits can no longer land", async () => {
    const w = await world({
        posts: [post("old", FEED, "2026-11-20T00:00:00Z")],
    })
    let queries = 0
    const listDiscoveredWhileSubscribed =
        w.deps.posts.listDiscoveredWhileSubscribed.bind(w.deps.posts)
    const deps: DigestGenerationDeps = {
        ...w.deps,
        emptyPeriods: new Map(),
        posts: {
            listDiscoveredWhileSubscribed: (...args) => {
                queries++
                return listDiscoveredWhileSubscribed(...args)
            },
        },
    }
    await runDigestTick(deps)
    w.setNow("2026-11-23T14:00:00Z")
    await runDigestTick(deps)
    w.setNow("2026-11-23T18:00:00Z")
    await runDigestTick(deps)
    assert.equal(queries, 2)
})
