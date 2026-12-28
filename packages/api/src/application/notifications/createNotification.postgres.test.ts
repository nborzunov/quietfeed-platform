import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { DatabaseHandle } from "../../infrastructure/db/databaseHandle.js"
import { migrateWithLock } from "../../infrastructure/db/migrateWithLock.js"
import * as schema from "../../infrastructure/db/schema.js"
import { bullmqEmailDeliveryQueue } from "../../infrastructure/delivery/bullmqEmailQueue.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { PostgresEmailDeliveryRepository } from "../../infrastructure/notifications/postgresEmailDeliveryRepository.js"
import { PostgresNotificationRepository } from "../../infrastructure/notifications/postgresNotificationRepository.js"
import { PostgresNotificationSettingsRepository } from "../../infrastructure/notifications/postgresNotificationSettingsRepository.js"
import { PostgresSubscriptionRepository } from "../../infrastructure/subscriptions/postgresSubscriptionRepository.js"
import { reconcileDeliveries } from "../delivery/reconcileDeliveries.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { POLICY, waitingEmails } from "../../test/support/deliveryFixtures.js"
import { testQueues } from "../../test/support/testQueues.js"
import {
    createNotification,
    type NotificationDeps,
} from "./createNotification.js"

if (
    process.env.REQUIRE_DATABASE_TESTS === "1" &&
    !process.env.TEST_DATABASE_URL
) {
    throw new Error("TEST_DATABASE_URL is required for PostgreSQL verification")
}

test(
    "PostgreSQL: concurrent creates from two instances store one notification and one delivery",
    { skip: !process.env.TEST_DATABASE_URL },
    async () => {
        const pool = new Pool({
            connectionString: process.env.TEST_DATABASE_URL,
        })
        try {
            const db = drizzle(pool, { schema })
            await migrateWithLock(pool)
            const userId = `u-${randomUUID()}`
            const rssLink = `https://example.com/delivery-test/${randomUUID()}`
            const postId = `p-${randomUUID()}`
            const now = new Date()
            await db.insert(schema.users).values({
                id: userId,
                email: `${userId}@example.com`,
                createdAt: now,
            })
            await db
                .insert(schema.sources)
                .values({ rssLink, lastFetchAt: now })
            await db.insert(schema.posts).values({
                id: postId,
                rssLink,
                title: "T",
                link: "https://example.com/p",
                pubDate: now,
                content: "",
                contentSnippet: "",
                summary: "",
            })
            await db.insert(schema.subscriptions).values({
                userId,
                rssLink,
                notify: true,
                notifyEmail: true,
            })

            const queues = await testQueues()
            const instance = (): NotificationDeps => {
                const handle = new DatabaseHandle(db, pool)
                return {
                    notifications: new PostgresNotificationRepository(handle),
                    emailDeliveries: new PostgresEmailDeliveryRepository(
                        handle,
                    ),
                    notificationSettings:
                        new PostgresNotificationSettingsRepository(handle),
                    subscriptions: new PostgresSubscriptionRepository(handle),
                    transaction: handle.transaction.bind(handle),
                    events: new MemoryEventBus<EventPayloads>(),
                    emailQueue: bullmqEmailDeliveryQueue(queues.jobs),
                    pushDevices: featuresOff.pushDevices,
                    pushQueue: featuresOff.pushQueue,
                    log: { info() {}, warn() {} },
                    now: () => now,
                }
            }
            const input = {
                userId,
                target: { type: "new_post" as const, postId, rssLink },
            }
            const records = await Promise.all([
                createNotification(instance(), input),
                createNotification(instance(), input),
                createNotification(instance(), input),
            ])

            assert.equal(records.filter((record) => record.created).length, 1)
            assert.equal(new Set(records.map((r) => r.notification.id)).size, 1)
            assert.equal(new Set(records.map((r) => r.delivery?.id)).size, 1)
            const stored = await db
                .select()
                .from(schema.emailDeliveries)
                .where(eq(schema.emailDeliveries.userId, userId))
            assert.equal(stored.length, 1)
            assert.equal(stored[0]!.status, "pending")
            // All three queued the one delivery, as one job.
            assert.deepEqual(await waitingEmails(queues), [stored[0]!.id])

            // Redis lost its data: the sweep queues what PostgreSQL has pending.
            const swept = await testQueues()
            const deps = instance()
            await reconcileDeliveries(
                {
                    ...deps,
                    policy: POLICY,
                    emailQueue: bullmqEmailDeliveryQueue(swept.jobs),
                    now: () => new Date(now.getTime() + 10 * 60 * 1000),
                },
                { limit: 1000 },
            )
            assert.ok((await waitingEmails(swept)).includes(stored[0]!.id))
        } finally {
            await pool.end()
        }
    },
)
