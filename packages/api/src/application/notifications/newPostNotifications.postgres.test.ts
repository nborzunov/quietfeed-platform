import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { Post } from "../../domain/posts/post.js"
import { DatabaseHandle } from "../../infrastructure/db/databaseHandle.js"
import { migrateWithLock } from "../../infrastructure/db/migrateWithLock.js"
import * as schema from "../../infrastructure/db/schema.js"
import { bullmqEmailDeliveryQueue } from "../../infrastructure/delivery/bullmqEmailQueue.js"
import { MemoryEventBus } from "../../infrastructure/events/memoryEventBus.js"
import { PostgresEmailDeliveryRepository } from "../../infrastructure/notifications/postgresEmailDeliveryRepository.js"
import { PostgresNotificationRepository } from "../../infrastructure/notifications/postgresNotificationRepository.js"
import { PostgresNotificationSettingsRepository } from "../../infrastructure/notifications/postgresNotificationSettingsRepository.js"
import { PostgresPostRepository } from "../../infrastructure/posts/postgresPostRepository.js"
import { PostgresSourceHistoryRepository } from "../../infrastructure/sources/postgresSourceHistoryRepository.js"
import { PostgresSourceRepository } from "../../infrastructure/sources/postgresSourceRepository.js"
import { PostgresSubscriptionRepository } from "../../infrastructure/subscriptions/postgresSubscriptionRepository.js"
import { PostgresUserPostRepository } from "../../infrastructure/userPosts/postgresUserPostRepository.js"
import { refreshSource } from "../sources/refreshSource.js"
import { subscribeToSource } from "../subscriptions/subscribeToSource.js"
import {
    announceNotifications,
    recordSourceNotifications,
    type NotificationDeps,
} from "./createNotification.js"
import { newPostsHook } from "./newPostNotifications.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import { waitingEmails } from "../../test/support/deliveryFixtures.js"
import { testQueues } from "../../test/support/testQueues.js"
import { featuresOff } from "../../test/support/featuresOff.js"

if (
    process.env.REQUIRE_DATABASE_TESTS === "1" &&
    !process.env.TEST_DATABASE_URL
) {
    throw new Error("TEST_DATABASE_URL is required for PostgreSQL verification")
}

test(
    "PostgreSQL: two instances crawling the same new Posts store one notification and one email delivery each",
    { skip: !process.env.TEST_DATABASE_URL },
    async () => {
        const pool = new Pool({
            connectionString: process.env.TEST_DATABASE_URL,
        })
        try {
            const db = drizzle(pool, { schema })
            await migrateWithLock(pool)
            const userId = `u-${randomUUID()}`
            const rssLink = `https://example.com/new-posts-test/${randomUUID()}`
            const start = new Date("2026-11-23T12:00:00.000Z")
            await db.insert(schema.users).values({
                id: userId,
                email: `${userId}@example.com`,
                createdAt: start,
            })
            await db.insert(schema.sources).values({
                rssLink,
                title: "Example",
                lastFetchAt: new Date("2026-11-20T00:00:00.000Z"),
            })
            await db.insert(schema.subscriptions).values({
                userId,
                rssLink,
                notify: true,
                notifyEmail: true,
            })

            let items: Post[] = []
            const post = (id: string) =>
                new Post({
                    id: `${rssLink}#${id}`,
                    rssLink,
                    title: id,
                    link: `https://example.com/${id}`,
                    publishedAt: start,
                    content: "",
                    contentSnippet: "",
                    summary: "",
                })
            const feeds = {
                fetch: async () => ({
                    title: "Example",
                    fetchedAt: new Date(),
                    items: fetchedItems(items),
                }),
            }
            const queues = await testQueues()
            /** One API instance: its own connection handle, repositories and refresh coalescing. */
            const instance = () => {
                const handle = new DatabaseHandle(db, pool)
                const repositories = {
                    sources: new PostgresSourceRepository(handle),
                    sourceHistories: new PostgresSourceHistoryRepository(
                        handle,
                    ),
                    posts: new PostgresPostRepository(handle),
                    subscriptions: new PostgresSubscriptionRepository(handle),
                    userPosts: new PostgresUserPostRepository(handle),
                    transaction: handle.transaction.bind(handle),
                }
                const events = new MemoryEventBus<EventPayloads>()
                const notificationDeps: NotificationDeps = {
                    notifications: new PostgresNotificationRepository(handle),
                    emailDeliveries: new PostgresEmailDeliveryRepository(
                        handle,
                    ),
                    notificationSettings:
                        new PostgresNotificationSettingsRepository(handle),
                    subscriptions: repositories.subscriptions,
                    transaction: repositories.transaction,
                    events,
                    emailQueue: bullmqEmailDeliveryQueue(queues.jobs),
                    pushDevices: featuresOff.pushDevices,
                    pushQueue: featuresOff.pushQueue,
                    log: { info() {}, warn() {} },
                    now: () => new Date(),
                }
                return {
                    ...featuresOff,
                    ...repositories,
                    feeds,
                    events,
                    newPosts: newPostsHook({
                        notify: {
                            recordSourceNotifications: (input) =>
                                recordSourceNotifications(
                                    notificationDeps,
                                    input,
                                ),
                            announceNotifications: (record) =>
                                announceNotifications(notificationDeps, record),
                        },
                        userPosts: repositories.userPosts,
                        events,
                        log: { warn() {} },
                    }),
                }
            }
            const stored = () =>
                db
                    .select()
                    .from(schema.notifications)
                    .where(eq(schema.notifications.userId, userId))
            const deliveries = () =>
                db
                    .select()
                    .from(schema.emailDeliveries)
                    .where(eq(schema.emailDeliveries.userId, userId))

            // Both instances run the scheduled crawl's step for this Source at once.
            // (Not crawlSources: it would crawl every Source in the shared test database.)
            items = [post("a"), post("b")]
            const crawledAt = new Date("2026-11-23T12:00:00.000Z")
            await Promise.all([
                refreshSource(rssLink, instance(), "automatic", crawledAt),
                refreshSource(rssLink, instance(), "automatic", crawledAt),
            ])
            assert.deepEqual((await stored()).map((row) => row.type).sort(), [
                "new_post",
                "new_post",
            ])

            // Manual refreshes on both instances fetch the same Posts again, then a burst.
            items = [post("a"), post("b"), ...["c", "d", "e", "f"].map(post)]
            const later = new Date(Date.now() + 10 * 60 * 1000)
            await Promise.all([
                refreshSource(rssLink, instance(), "manual", later),
                refreshSource(rssLink, instance(), "manual", later),
            ])
            await refreshSource(
                rssLink,
                instance(),
                "manual",
                new Date(later.getTime() + 10 * 60 * 1000),
            )
            const rows = await stored()
            assert.deepEqual(rows.map((row) => row.type).sort(), [
                "new_post",
                "new_post",
                "new_posts_burst",
            ])
            const burst = rows.find((row) => row.type === "new_posts_burst")
            assert.deepEqual(
                (burst?.payload as { postIds: string[] }).postIds.sort(),
                ["c", "d", "e", "f"].map((id) => `${rssLink}#${id}`),
            )
            const sent = await deliveries()
            assert.equal(sent.length, 3)
            // One job each, however many instances queued it.
            assert.deepEqual(
                (await waitingEmails(queues)).sort(),
                sent.map((row) => row.id).sort(),
            )
            const unread = await db
                .select()
                .from(schema.userPosts)
                .where(eq(schema.userPosts.userId, userId))
            assert.equal(unread.length, 6)
            assert.ok(unread.every((row) => row.readState === "unread"))
        } finally {
            await pool.end()
        }
    },
)

test(
    "PostgreSQL: a crawl that overlaps a resubscribe never notifies the resubscriber",
    { skip: !process.env.TEST_DATABASE_URL },
    async () => {
        const pool = new Pool({
            connectionString: process.env.TEST_DATABASE_URL,
        })
        try {
            const db = drizzle(pool, { schema })
            await migrateWithLock(pool)
            const userId = `u-${randomUUID()}`
            const rssLink = `https://example.com/subscribe-race/${randomUUID()}`
            const start = new Date("2026-11-23T12:00:00.000Z")
            await db.insert(schema.users).values({
                id: userId,
                email: `${userId}@example.com`,
                createdAt: start,
            })
            await db.insert(schema.sources).values({
                rssLink,
                title: "Example",
                lastFetchAt: new Date("2026-11-20T00:00:00.000Z"),
            })
            // Unsubscribed earlier; Notify survives, so resubscribing restores it.
            await db.insert(schema.subscriptions).values({
                userId,
                rssLink,
                notify: true,
                notifyEmail: true,
                subscribedAt: new Date("2026-11-01T00:00:00.000Z"),
                removedAt: new Date("2026-11-10T00:00:00.000Z"),
            })

            const postId = `${rssLink}#x`
            let reachedPause!: () => void
            const paused = new Promise<void>((resolve) => {
                reachedPause = resolve
            })
            let resume!: () => void
            const resumed = new Promise<void>((resolve) => {
                resume = resolve
            })

            const crawlHandle = new DatabaseHandle(db, pool)
            const crawlPosts = new PostgresPostRepository(crawlHandle)
            const crawlRepositories = {
                sources: new PostgresSourceRepository(crawlHandle),
                sourceHistories: new PostgresSourceHistoryRepository(
                    crawlHandle,
                ),
                // The crawl stores its Posts, then waits mid-transaction.
                posts: Object.assign(Object.create(crawlPosts), {
                    async saveAll(posts: Post[]) {
                        const stored = await crawlPosts.saveAll(posts)
                        reachedPause()
                        await resumed
                        return stored
                    },
                }) as PostgresPostRepository,
                subscriptions: new PostgresSubscriptionRepository(crawlHandle),
                userPosts: new PostgresUserPostRepository(crawlHandle),
                transaction: crawlHandle.transaction.bind(crawlHandle),
            }
            const events = new MemoryEventBus<EventPayloads>()
            const notificationDeps: NotificationDeps = {
                notifications: new PostgresNotificationRepository(crawlHandle),
                emailDeliveries: new PostgresEmailDeliveryRepository(
                    crawlHandle,
                ),
                notificationSettings:
                    new PostgresNotificationSettingsRepository(crawlHandle),
                subscriptions: crawlRepositories.subscriptions,
                transaction: crawlRepositories.transaction,
                events,
                emailQueue: featuresOff.emailQueue,
                pushDevices: featuresOff.pushDevices,
                pushQueue: featuresOff.pushQueue,
                log: { info() {}, warn() {} },
                now: () => new Date(),
            }
            const crawl = refreshSource(
                rssLink,
                {
                    ...featuresOff,
                    ...crawlRepositories,
                    events,
                    feeds: {
                        fetch: async () => ({
                            title: "Example",
                            fetchedAt: new Date(),
                            items: fetchedItems([
                                new Post({
                                    id: postId,
                                    rssLink,
                                    title: "x",
                                    link: "https://example.com/x",
                                    publishedAt: start,
                                    content: "",
                                    contentSnippet: "",
                                    summary: "",
                                }),
                            ]),
                        }),
                    },
                    newPosts: newPostsHook({
                        notify: {
                            recordSourceNotifications: (input) =>
                                recordSourceNotifications(
                                    notificationDeps,
                                    input,
                                ),
                            announceNotifications: (record) =>
                                announceNotifications(notificationDeps, record),
                        },
                        userPosts: crawlRepositories.userPosts,
                        events,
                        log: { warn() {} },
                    }),
                },
                "automatic",
                new Date(),
            )
            await paused

            // Another instance resubscribes while the crawl's Posts are uncommitted.
            const subscribeHandle = new DatabaseHandle(db, pool)
            const subscribing = subscribeToSource(
                { rawRssLink: rssLink, userId },
                {
                    ...featuresOff,
                    sources: new PostgresSourceRepository(subscribeHandle),
                    subscriptions: new PostgresSubscriptionRepository(
                        subscribeHandle,
                    ),
                    transaction:
                        subscribeHandle.transaction.bind(subscribeHandle),
                    sourceLinks: { resolve: async (link) => link },
                },
            )
            await Promise.race([subscribing, sleep(300)])
            resume()
            await Promise.all([crawl, subscribing])

            const notified = await db
                .select()
                .from(schema.notifications)
                .where(eq(schema.notifications.userId, userId))
            assert.deepEqual(notified, [])
            const userPosts = await db
                .select()
                .from(schema.userPosts)
                .where(eq(schema.userPosts.userId, userId))
            // Nothing stored: the Post has the default state, read.
            assert.deepEqual(userPosts, [])
            assert.equal(
                (
                    await new PostgresUserPostRepository(
                        new DatabaseHandle(db, pool),
                    ).find(userId, postId)
                )?.readState,
                "read",
            )
        } finally {
            await pool.end()
        }
    },
)
