import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { PostgresDigestRepository } from "../../infrastructure/digests/postgresDigestRepository.js"
import { DatabaseHandle } from "../../infrastructure/db/databaseHandle.js"
import { migrateWithLock } from "../../infrastructure/db/migrateWithLock.js"
import * as schema from "../../infrastructure/db/schema.js"
import { bullmqEmailDeliveryQueue } from "../../infrastructure/delivery/bullmqEmailQueue.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { PostgresEmailDeliveryRepository } from "../../infrastructure/notifications/postgresEmailDeliveryRepository.js"
import { PostgresNotificationRepository } from "../../infrastructure/notifications/postgresNotificationRepository.js"
import { PostgresNotificationSettingsRepository } from "../../infrastructure/notifications/postgresNotificationSettingsRepository.js"
import { PostgresPostRepository } from "../../infrastructure/posts/postgresPostRepository.js"
import { PostgresSubscriptionRepository } from "../../infrastructure/subscriptions/postgresSubscriptionRepository.js"
import { PostgresUserPostRepository } from "../../infrastructure/userPosts/postgresUserPostRepository.js"
import {
    announceNotification,
    recordNotification,
    type NotificationDeps,
} from "../notifications/createNotification.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { waitingEmails } from "../../test/support/deliveryFixtures.js"
import { testQueues } from "../../test/support/testQueues.js"
import {
    generateDueDigest,
    type DigestGenerationDeps,
} from "./generateDigests.js"

if (
    process.env.REQUIRE_DATABASE_TESTS === "1" &&
    !process.env.TEST_DATABASE_URL
) {
    throw new Error("TEST_DATABASE_URL is required for PostgreSQL verification")
}

const at = (iso: string) => new Date(iso)

test(
    "PostgreSQL: two instances build one Digest with one notification and one email delivery",
    { skip: !process.env.TEST_DATABASE_URL },
    async () => {
        const pool = new Pool({
            connectionString: process.env.TEST_DATABASE_URL,
        })
        try {
            const db = drizzle(pool, { schema })
            await migrateWithLock(pool)
            const userId = `u-${randomUUID()}`
            const feed = `https://example.com/digest-test/${randomUUID()}`
            const left = `https://example.com/digest-left/${randomUUID()}`
            await db.insert(schema.users).values({
                id: userId,
                email: `${userId}@example.com`,
                createdAt: at("2026-11-01T00:00:00Z"),
                timezone: "Europe/Ljubljana",
                digestEnabled: true,
                digestTime: "12:00",
                digestEmail: true,
            })
            await db.insert(schema.sources).values([
                { rssLink: feed, lastFetchAt: at("2026-11-01T00:00:00Z") },
                { rssLink: left, lastFetchAt: at("2026-11-01T00:00:00Z") },
            ])
            await db.insert(schema.subscriptions).values([
                {
                    userId,
                    rssLink: feed,
                    subscribedAt: at("2026-11-22T20:00:00Z"),
                },
                {
                    userId,
                    rssLink: left,
                    subscribedAt: at("2026-11-01T00:00:00Z"),
                    removedAt: at("2026-11-23T06:00:00Z"),
                },
            ])
            const post = (
                id: string,
                rssLink: string,
                discoveredAt: Date | null,
            ) => ({
                id: `${id}-${userId}`,
                rssLink,
                title: ` Title ${id} `,
                link: `https://example.com/${id}`,
                pubDate: new Date("2026-11-22T00:00:00.000Z"),
                content: "",
                contentSnippet: "",
                summary: "",
                discoveredAt,
            })
            await db
                .insert(schema.posts)
                .values([
                    post(
                        "before-subscribing",
                        feed,
                        at("2026-11-22T19:00:00Z"),
                    ),
                    post("a", feed, at("2026-11-22T21:00:00Z")),
                    post("b", feed, at("2026-11-23T10:59:59Z")),
                    post("at-end", feed, at("2026-11-23T11:00:00Z")),
                    post("pre-tracking", feed, null),
                    post("left-early", left, at("2026-11-23T05:00:00Z")),
                    post("left-late", left, at("2026-11-23T07:00:00Z")),
                ])
            await db.insert(schema.userPosts).values({
                userId,
                postId: `a-${userId}`,
                rssLink: feed,
                readState: "read",
            })

            const now = at("2026-11-23T11:03:00Z")
            const queues = await testQueues()
            const instance = (): DigestGenerationDeps & {
                settings: PostgresNotificationSettingsRepository
            } => {
                const handle = new DatabaseHandle(db, pool)
                const settings = new PostgresNotificationSettingsRepository(
                    handle,
                )
                const notificationDeps: NotificationDeps = {
                    notifications: new PostgresNotificationRepository(handle),
                    emailDeliveries: new PostgresEmailDeliveryRepository(
                        handle,
                    ),
                    notificationSettings: settings,
                    subscriptions: new PostgresSubscriptionRepository(handle),
                    transaction: handle.transaction.bind(handle),
                    events: new MemoryEventBus<EventPayloads>(),
                    emailQueue: bullmqEmailDeliveryQueue(queues.jobs),
                    pushDevices: featuresOff.pushDevices,
                    pushQueue: featuresOff.pushQueue,
                    log: { info() {}, warn() {} },
                    now: () => now,
                }
                return {
                    settings,
                    notificationSettings: settings,
                    digests: new PostgresDigestRepository(handle),
                    posts: new PostgresPostRepository(handle),
                    transaction: handle.transaction.bind(handle),
                    notify: {
                        record: (input) =>
                            recordNotification(notificationDeps, input),
                        announce: (record) =>
                            announceNotification(notificationDeps, record),
                    },
                    log: { info() {}, warn() {} },
                    now: () => now,
                }
            }
            const instances = [instance(), instance()]
            const settings = await instances[0]!.settings.find(userId)
            assert.ok(settings)
            const results = await Promise.all(
                instances.map((deps) => generateDueDigest(deps, settings)),
            )
            assert.equal(results.filter((digest) => digest).length, 1)

            const digests = await db
                .select()
                .from(schema.digests)
                .where(eq(schema.digests.userId, userId))
            assert.equal(digests.length, 1)
            // 12:00 in Ljubljana (UTC+1) on both days.
            assert.deepEqual(
                digests[0]!.periodStart,
                at("2026-11-22T11:00:00Z"),
            )
            assert.deepEqual(digests[0]!.periodEnd, at("2026-11-23T11:00:00Z"))

            const stored = await new PostgresDigestRepository(
                new DatabaseHandle(db, pool),
            ).findById(userId, digests[0]!.id)
            assert.deepEqual(
                stored?.posts.map((ref) =>
                    ref.postId.replace(`-${userId}`, ""),
                ),
                ["b", "left-early", "a"],
            )

            const notifications = await db
                .select()
                .from(schema.notifications)
                .where(eq(schema.notifications.userId, userId))
            assert.equal(notifications.length, 1)
            assert.deepEqual(notifications[0]!.payload, {
                postCount: 3,
                titles: ["Title b", "Title left-early", "Title a"],
            })
            const deliveries = await db
                .select()
                .from(schema.emailDeliveries)
                .where(eq(schema.emailDeliveries.userId, userId))
            assert.equal(deliveries.length, 1)
            assert.equal(deliveries[0]!.digestId, digests[0]!.id)
            assert.deepEqual(await waitingEmails(queues), [deliveries[0]!.id])

            // A later tick for the same period stores nothing.
            assert.equal(await generateDueDigest(instance(), settings), null)

            const states = await new PostgresUserPostRepository(
                new DatabaseHandle(db, pool),
            ).listByPostIds(userId, [`a-${userId}`, `b-${userId}`])
            assert.deepEqual(
                states.map((state) => [state.postId, state.readState]),
                [[`a-${userId}`, "read"]],
            )
        } finally {
            await pool.end()
        }
    },
)
