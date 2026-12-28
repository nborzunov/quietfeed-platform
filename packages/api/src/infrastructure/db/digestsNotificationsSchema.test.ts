import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { eq, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Pool } from "pg"
import { Digest } from "../../domain/digests/digest.js"
import { ImageAsset } from "../../domain/images/imageAsset.js"
import { EmailDelivery } from "../../domain/notifications/emailDelivery.js"
import { Notification } from "../../domain/notifications/notification.js"
import { Post } from "../../domain/posts/post.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { UserPost } from "../../domain/userPosts/userPost.js"
import { User } from "../../domain/users/user.js"
import { PostgresDigestRepository } from "../digests/postgresDigestRepository.js"
import { PostgresImageAssetRepository } from "../images/postgresImageAssetRepository.js"
import { PostgresEmailDeliveryRepository } from "../notifications/postgresEmailDeliveryRepository.js"
import { PostgresNotificationRepository } from "../notifications/postgresNotificationRepository.js"
import { PostgresNotificationSettingsRepository } from "../notifications/postgresNotificationSettingsRepository.js"
import { PostgresPostRepository } from "../posts/postgresPostRepository.js"
import { PostgresSubscriptionRepository } from "../subscriptions/postgresSubscriptionRepository.js"
import { PostgresUserPostRepository } from "../userPosts/postgresUserPostRepository.js"
import { PostgresUserRepository } from "../users/postgresUserRepository.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import type { Database } from "./database.js"
import type { DatabaseHandle } from "./databaseHandle.js"
import { migrationsFolder } from "./migrationsFolder.js"
import * as schema from "./schema.js"

const { skip, connect } = postgresTestDatabase()
const at = new Date("2026-11-20T12:00:00.000Z")
const day = 24 * 60 * 60 * 1000

/** Seeds one user, one Source with three Posts, and an active Subscription. */
async function withSeed(
    work: (context: {
        db: Database
        handle: DatabaseHandle
        userId: string
        otherId: string
        rssLink: string
        postIds: string[]
    }) => Promise<void>,
) {
    const { db, handle } = await connect()
    const run = randomUUID()
    const userId = `dn-user-${run}`
    const otherId = `dn-other-${run}`
    const rssLink = `https://example.com/${run}/feed.xml`
    const users = new PostgresUserRepository(handle)
    await users.save(
        new User({
            id: userId,
            email: `${userId}@example.com`,
            createdAt: at,
        }),
    )
    await users.save(
        new User({
            id: otherId,
            email: `${otherId}@example.com`,
            createdAt: at,
        }),
    )
    await db.insert(schema.sources).values({ rssLink, lastFetchAt: at })
    const postIds = [0, 1, 2].map((index) => `${run}-post-${index}`)
    await new PostgresPostRepository(handle).saveAll(
        postIds.map(
            (id) =>
                new Post({
                    id,
                    rssLink,
                    title: `Title ${id}`,
                    link: `https://example.com/${id}`,
                    publishedAt: at,
                    content: "",
                    contentSnippet: "",
                    summary: "",
                }),
        ),
    )
    await new PostgresSubscriptionRepository(handle).create(
        new Subscription({ userId, rssLink, subscribedAt: at }),
    )
    await work({ db, handle, userId, otherId, rssLink, postIds })
}

/** Resolves to the violated constraint name. */
async function violation(work: Promise<unknown>): Promise<string> {
    try {
        await work
    } catch (error) {
        let current: unknown = error
        while (typeof current === "object" && current !== null) {
            if (
                "constraint" in current &&
                typeof current.constraint === "string"
            )
                return current.constraint
            current = "cause" in current ? current.cause : undefined
        }
        throw error
    }
    assert.fail("expected a constraint violation")
}

test(
    "migration 0009 rolls forward over existing data and leaves old Posts undiscovered",
    { skip },
    async () => {
        const admin = new Pool({
            connectionString: process.env.TEST_DATABASE_URL,
        })
        const name = `dn_migration_${randomUUID().replaceAll("-", "")}`
        const folder = await mkdtemp(join(tmpdir(), "migrations-"))
        try {
            await admin.query(`create database ${name}`)
            const url = new URL(process.env.TEST_DATABASE_URL!)
            url.pathname = `/${name}`
            const pool = new Pool({ connectionString: url.toString() })
            try {
                const db = drizzle(pool, { schema })
                // Apply everything before 0009 first.
                await cp(migrationsFolder(), folder, { recursive: true })
                const journalPath = join(folder, "meta/_journal.json")
                const journal = JSON.parse(await readFile(journalPath, "utf8"))
                const entries = journal.entries as { tag: string }[]
                const index = entries.findIndex(
                    (entry) => entry.tag === "0009_digests_notifications",
                )
                assert.ok(index > 0)
                await writeFile(
                    journalPath,
                    JSON.stringify({
                        ...journal,
                        entries: entries.slice(0, index),
                    }),
                )
                await migrate(db, { migrationsFolder: folder })
                await pool.query(
                    `insert into users (id, email, created_at) values ('old', 'old@example.com', now())`,
                )
                await pool.query(
                    `insert into sources (rss_link, last_fetch_at) values ('https://example.com/old.xml', now())`,
                )
                await pool.query(
                    `insert into posts (id, rss_link, title, link, pub_date, content, content_snippet, summary)
                     values ('old-post', 'https://example.com/old.xml', 't', 'l', 'p', 'c', 's', 's')`,
                )
                await pool.query(
                    `insert into subscriptions (user_id, rss_link) values ('old', 'https://example.com/old.xml')`,
                )

                // Then 0009 and 0010; 0011 turns `pub_date` into a timestamp.
                const through = entries.findIndex(
                    (entry) => entry.tag === "0010_email_delivery_sending",
                )
                await writeFile(
                    journalPath,
                    JSON.stringify({
                        ...journal,
                        entries: entries.slice(0, through + 1),
                    }),
                )
                await migrate(db, { migrationsFolder: folder })
                await pool.query(
                    `insert into posts (id, rss_link, title, link, pub_date, content, content_snippet, summary)
                     values ('new-post', 'https://example.com/old.xml', 't', 'l', 'p', 'c', 's', 's')`,
                )
                const posts = await pool.query<{
                    id: string
                    discovered_at: Date | null
                }>(`select id, discovered_at from posts order by id`)
                assert.deepEqual(
                    posts.rows.map((row) => [
                        row.id,
                        row.discovered_at !== null,
                    ]),
                    [
                        ["new-post", true],
                        ["old-post", false],
                    ],
                )
                const user = await pool.query(
                    `select timezone, email_enabled, digest_enabled, digest_frequency, digest_weekday, digest_time, digest_email from users`,
                )
                assert.deepEqual(user.rows[0], {
                    timezone: null,
                    email_enabled: true,
                    digest_enabled: false,
                    digest_frequency: "daily",
                    digest_weekday: 5,
                    digest_time: "12:00",
                    digest_email: false,
                })
                const subscription = await pool.query(
                    `select notify, notify_email from subscriptions`,
                )
                assert.deepEqual(subscription.rows[0], {
                    notify: false,
                    notify_email: false,
                })
            } finally {
                await pool.end()
            }
        } finally {
            await admin.query(`drop database if exists ${name}`)
            await admin.end()
            await rm(folder, { recursive: true, force: true })
        }
    },
)

test(
    "user settings columns reject invalid Digest schedules",
    { skip },
    async () => {
        await withSeed(async ({ db, userId }) => {
            const update = (
                values: Partial<typeof schema.users.$inferInsert>,
            ) =>
                db
                    .update(schema.users)
                    .set(values)
                    .where(eq(schema.users.id, userId))
            assert.equal(
                await violation(update({ digestFrequency: "hourly" })),
                "users_digest_frequency_check",
            )
            assert.equal(
                await violation(update({ digestWeekday: 0 })),
                "users_digest_weekday_check",
            )
            assert.equal(
                await violation(update({ digestWeekday: 8 })),
                "users_digest_weekday_check",
            )
            assert.equal(
                await violation(update({ digestTime: "24:00" })),
                "users_digest_time_check",
            )
            assert.equal(
                await violation(update({ digestTime: "9:00" })),
                "users_digest_time_check",
            )
        })
    },
)

test(
    "a Digest is unique per user and period start, and its Posts are unique and ordered",
    { skip },
    async () => {
        await withSeed(
            async ({ db, handle, userId, otherId, rssLink, postIds }) => {
                const digests = new PostgresDigestRepository(handle)
                const digest = (id: string, user = userId, start = at) =>
                    new Digest({
                        id,
                        userId: user,
                        frequency: "daily",
                        periodStart: start,
                        periodEnd: new Date(+start + day),
                        createdAt: new Date(+start + day),
                        posts: postIds.map((postId) => ({ postId, rssLink })),
                    })
                const first = `${userId}-d1`
                assert.equal(await digests.create(digest(first)), true)
                // Same period from a second instance or a retry: nothing new.
                assert.equal(
                    await digests.create(digest(`${userId}-d2`)),
                    false,
                )
                assert.equal(
                    await violation(
                        db.insert(schema.digests).values({
                            id: `${userId}-raw`,
                            userId,
                            frequency: "weekly",
                            periodStart: at,
                            periodEnd: new Date(+at + 7 * day),
                        }),
                    ),
                    "digests_user_id_period_start_unique",
                )
                // Another user may have the same period.
                assert.equal(
                    await digests.create(digest(`${otherId}-d1`, otherId)),
                    true,
                )
                assert.equal(
                    await violation(
                        db.insert(schema.digests).values({
                            id: `${userId}-backwards`,
                            userId,
                            frequency: "daily",
                            periodStart: at,
                            periodEnd: at,
                        }),
                    ),
                    "digests_period_check",
                )
                assert.equal(
                    await violation(
                        db.insert(schema.digestPosts).values({
                            digestId: first,
                            postId: postIds[0]!,
                            rssLink,
                            position: 9,
                        }),
                    ),
                    "digest_posts_pkey",
                )
                assert.equal(
                    await violation(
                        db.insert(schema.digestPosts).values({
                            digestId: `${otherId}-d1`,
                            postId: `${postIds[0]}-missing`,
                            rssLink,
                            position: 7,
                        }),
                    ),
                    "digest_posts_post_fk",
                )

                const stored = await digests.findById(userId, first)
                assert.deepEqual(
                    stored?.posts.map((post) => post.postId),
                    postIds,
                )
                assert.equal(await digests.findById(otherId, first), null)

                const later = `${userId}-d3`
                await digests.create(digest(later, userId, new Date(+at + day)))
                assert.equal((await digests.findLatest(userId))?.id, later)
                const page = await digests.listByUser(userId, { limit: 1 })
                assert.deepEqual(
                    page.items.map((item) => [item.id, item.postCount]),
                    [[later, 3]],
                )
                const next = await digests.listByUser(userId, {
                    limit: 1,
                    cursor: page.nextCursor!,
                })
                assert.deepEqual(
                    next.items.map((item) => item.id),
                    [first],
                )
                assert.equal(next.nextCursor, null)
            },
        )
    },
)

test(
    "notifications are unique per user and Post, per user and Digest, and per burst",
    { skip },
    async () => {
        await withSeed(
            async ({ db, handle, userId, otherId, rssLink, postIds }) => {
                const notifications = new PostgresNotificationRepository(handle)
                const newPost = (
                    id: string,
                    user = userId,
                    postId = postIds[0]!,
                ) =>
                    new Notification({
                        id,
                        userId: user,
                        target: { type: "new_post", postId, rssLink },
                        createdAt: at,
                    })
                const first = await notifications.create(
                    newPost(`${userId}-n1`),
                )
                assert.equal(first.created, true)
                const again = await notifications.create(
                    newPost(`${userId}-n2`),
                )
                assert.deepEqual(
                    [again.created, again.notification.id],
                    [false, `${userId}-n1`],
                )
                assert.equal(
                    (
                        await notifications.create(
                            newPost(`${otherId}-n1`, otherId),
                        )
                    ).created,
                    true,
                )
                // The partial unique index holds even if a writer used another key.
                assert.equal(
                    await violation(
                        db.insert(schema.notifications).values({
                            id: `${userId}-raw-post`,
                            userId,
                            type: "new_post",
                            dedupeKey: "something-else",
                            postId: postIds[0]!,
                            rssLink,
                        }),
                    ),
                    "notifications_user_id_post_id_new_post_unique",
                )

                const burstIds = [...postIds, `${postIds[0]}-x`]
                await db.insert(schema.posts).values({
                    id: burstIds[3]!,
                    rssLink,
                    title: "x",
                    link: "x",
                    pubDate: null,
                    content: "",
                    contentSnippet: "",
                    summary: "",
                })
                const burst = (id: string) =>
                    new Notification({
                        id,
                        userId,
                        target: {
                            type: "new_posts_burst",
                            rssLink,
                            postIds: burstIds,
                        },
                        createdAt: new Date(+at + 1000),
                    })
                assert.equal(
                    (await notifications.create(burst(`${userId}-b1`))).created,
                    true,
                )
                assert.equal(
                    (await notifications.create(burst(`${userId}-b2`))).created,
                    false,
                )

                await new PostgresDigestRepository(handle).create(
                    new Digest({
                        id: `${userId}-digest`,
                        userId,
                        frequency: "daily",
                        periodStart: at,
                        periodEnd: new Date(+at + day),
                        createdAt: at,
                        posts: [{ postId: postIds[0]!, rssLink }],
                    }),
                )
                const digestReady = (id: string) =>
                    new Notification({
                        id,
                        userId,
                        target: {
                            type: "digest",
                            digestId: `${userId}-digest`,
                            postCount: 1,
                            titles: ["One"],
                        },
                        createdAt: new Date(+at + 2000),
                    })
                assert.equal(
                    (await notifications.create(digestReady(`${userId}-g1`)))
                        .created,
                    true,
                )
                assert.equal(
                    await violation(
                        db.insert(schema.notifications).values({
                            id: `${userId}-raw-digest`,
                            userId,
                            type: "digest",
                            dedupeKey: "another-key",
                            digestId: `${userId}-digest`,
                        }),
                    ),
                    "notifications_user_id_digest_id_unique",
                )
                for (const values of [
                    { type: "new_post", rssLink },
                    { type: "new_posts_burst" },
                    { type: "digest" },
                    { type: "digest", digestId: `${userId}-digest`, rssLink },
                    { type: "unknown", rssLink },
                ]) {
                    const constraint = await violation(
                        db.insert(schema.notifications).values({
                            id: randomUUID(),
                            userId,
                            dedupeKey: randomUUID(),
                            ...values,
                        }),
                    )
                    assert.match(
                        constraint,
                        /^notifications_(target|type)_check$/,
                    )
                }

                // Reading.
                assert.equal(
                    (await notifications.countUnread(userId)).unreadCount,
                    3,
                )
                const page = await notifications.listByUser(userId, {
                    limit: 2,
                })
                assert.deepEqual(
                    page.items.map((item) => item.type),
                    ["digest", "new_posts_burst"],
                )
                const rest = await notifications.listByUser(userId, {
                    limit: 2,
                    cursor: page.nextCursor!,
                })
                assert.deepEqual(
                    rest.items.map((item) => item.type),
                    ["new_post"],
                )
                assert.equal(rest.nextCursor, null)
                const stored = await notifications.findById(
                    userId,
                    `${userId}-b1`,
                )
                assert.deepEqual(stored?.target, {
                    type: "new_posts_burst",
                    rssLink,
                    postIds: burstIds,
                })

                // Opening a Post looks up only what it can read: never the burst.
                const readAt = new Date(+at + day)
                assert.equal(
                    await notifications.markPostRead(
                        userId,
                        postIds[0]!,
                        readAt,
                    ),
                    1,
                )
                assert.equal(
                    await notifications.markPostRead(
                        userId,
                        postIds[0]!,
                        readAt,
                    ),
                    0,
                )
                assert.equal(
                    await notifications.markPostRead(
                        userId,
                        burstIds[3]!,
                        readAt,
                    ),
                    0,
                )
                assert.equal(
                    (await notifications.countUnread(userId)).unreadCount,
                    2,
                )
                const read = await notifications.markRead(
                    userId,
                    `${userId}-b1`,
                    readAt,
                )
                assert.equal(
                    read?.notification.readAt?.getTime(),
                    readAt.getTime(),
                )
                assert.equal(read?.changed, true)
                assert.equal(
                    await notifications.markRead(
                        otherId,
                        `${userId}-b1`,
                        readAt,
                    ),
                    null,
                )
                assert.equal(await notifications.markAllRead(userId, readAt), 1)
                assert.equal(
                    (await notifications.countUnread(userId)).unreadCount,
                    0,
                )
                assert.equal(
                    (await notifications.countUnread(otherId)).unreadCount,
                    1,
                )
            },
        )
    },
)

test(
    "an email delivery is unique per target and names exactly one target",
    { skip },
    async () => {
        await withSeed(async ({ db, handle, userId, rssLink, postIds }) => {
            const notifications = new PostgresNotificationRepository(handle)
            await notifications.create(
                new Notification({
                    id: `${userId}-n`,
                    userId,
                    target: { type: "new_post", postId: postIds[1]!, rssLink },
                    createdAt: at,
                }),
            )
            await new PostgresDigestRepository(handle).create(
                new Digest({
                    id: `${userId}-digest`,
                    userId,
                    frequency: "weekly",
                    periodStart: at,
                    periodEnd: new Date(+at + 7 * day),
                    createdAt: at,
                    posts: [{ postId: postIds[1]!, rssLink }],
                }),
            )
            const deliveries = new PostgresEmailDeliveryRepository(handle)
            const forNotification = (id: string) =>
                new EmailDelivery({
                    id,
                    userId,
                    target: {
                        kind: "notification",
                        notificationId: `${userId}-n`,
                    },
                    createdAt: at,
                })
            assert.equal(
                (await deliveries.enqueue(forNotification(`${userId}-e1`)))
                    .created,
                true,
            )
            const twice = await deliveries.enqueue(
                forNotification(`${userId}-e2`),
            )
            assert.deepEqual(
                [twice.created, twice.delivery.id],
                [false, `${userId}-e1`],
            )
            const forDigest = (id: string) =>
                new EmailDelivery({
                    id,
                    userId,
                    target: { kind: "digest", digestId: `${userId}-digest` },
                    createdAt: at,
                })
            assert.equal(
                (await deliveries.enqueue(forDigest(`${userId}-e3`))).created,
                true,
            )
            assert.equal(
                (await deliveries.enqueue(forDigest(`${userId}-e4`))).created,
                false,
            )
            assert.equal(
                await violation(
                    db.insert(schema.emailDeliveries).values({
                        id: randomUUID(),
                        userId,
                        digestId: `${userId}-digest`,
                    }),
                ),
                "email_deliveries_digest_id_unique",
            )
            assert.equal(
                await violation(
                    db.insert(schema.emailDeliveries).values({
                        id: randomUUID(),
                        userId,
                    }),
                ),
                "email_deliveries_target_check",
            )
            assert.equal(
                await violation(
                    db.insert(schema.emailDeliveries).values({
                        id: randomUUID(),
                        userId,
                        notificationId: `${userId}-n`,
                        digestId: `${userId}-digest`,
                    }),
                ),
                "email_deliveries_target_check",
            )

            const stuck = await deliveries.listStuck({
                olderThan: new Date(+at + 1000),
                // The shared test database keeps rows from earlier runs.
                limit: 1_000_000,
            })
            assert.deepEqual(
                stuck
                    .filter((delivery) => delivery.userId === userId)
                    .map((delivery) => delivery.id)
                    .sort(),
                [`${userId}-e1`, `${userId}-e3`],
            )
            const first = (await deliveries.findById(`${userId}-e1`))!
            const firstSending = first.markSending(new Date(+at + 5))
            assert.equal(await deliveries.transition(first, firstSending), true)
            const sent = firstSending.markSent(new Date(+at + 10))
            assert.equal(await deliveries.transition(firstSending, sent), true)
            // A writer holding a stale view can never overwrite `sent`.
            assert.equal(
                await deliveries.transition(
                    firstSending,
                    firstSending.markFailed(new Date(+at + 11), "late"),
                ),
                false,
            )
            assert.equal(
                await deliveries.transition(
                    first,
                    first.markFailed(new Date(+at + 11), "late"),
                ),
                false,
            )
            assert.deepEqual(
                await deliveries.findByTarget({
                    kind: "notification",
                    notificationId: `${userId}-n`,
                }),
                sent,
            )

            // Claiming a delivery succeeds once, even when racing.
            const pending = (await deliveries.findById(`${userId}-e3`))!
            const sending = pending.markSending(new Date(+at + 20))
            const claims = await Promise.all([
                deliveries.transition(pending, sending),
                deliveries.transition(pending, sending),
            ])
            assert.deepEqual(claims.sort(), [false, true])
            const claimed = await deliveries.findById(`${userId}-e3`)
            assert.equal(claimed?.status, "sending")
            assert.equal(claimed?.attempts, 0)

            const stale = await deliveries.listStuck({
                olderThan: new Date(+at + 1000),
                limit: 1_000_000,
            })
            assert.deepEqual(
                stale
                    .filter((delivery) => delivery.userId === userId)
                    .map((delivery) => [delivery.id, delivery.status]),
                [[`${userId}-e3`, "sending"]],
            )

            // Leases run on the database clock. This claim was stamped days
            // ago by the caller's clock, so it is taken over.
            const staleClaim = (await deliveries.findById(`${userId}-e3`))!
            const takenOver = await deliveries.claim(staleClaim, 60_000)
            assert.equal(takenOver?.status, "sending")
            assert.equal(
                await deliveries.claim(staleClaim, 0),
                null,
                "stale view",
            )
            // The new claim, stamped with the database clock, is held for its lease.
            assert.equal(await deliveries.claim(takenOver!, 60_000), null)
            const again = await deliveries.claim(takenOver!, 0)
            assert.ok(again)
            assert.equal(
                await deliveries.transition(again, again.markSent(new Date())),
                true,
                "the claim time read back matches the stored one",
            )
            // A finished delivery is never claimed, even through a lease of 0.
            const done = (await deliveries.findById(`${userId}-e1`))!
            assert.equal(done.status, "sent")
            assert.equal(await deliveries.claim(done, 0), null)
            assert.equal(
                (await deliveries.findById(`${userId}-e1`))?.status,
                "sent",
            )
        })
    },
)

test(
    "an image asset is unique per origin URL and ready only with a content hash",
    { skip },
    async () => {
        await withSeed(async ({ db, handle, userId }) => {
            const images = new PostgresImageAssetRepository(handle)
            const originUrl = `https://images.example.com/${userId}.jpg`
            const pending = new ImageAsset({ originUrl, createdAt: at })
            assert.equal((await images.register(pending)).created, true)
            assert.equal(
                (
                    await images.register(
                        new ImageAsset({ originUrl, createdAt: at }),
                    )
                ).created,
                false,
            )
            const ready = pending
                .recordAttempt(at)
                .markReady(new Date(+at + 1), {
                    contentHash: "abc",
                    variants: {
                        "160": "abc/160.webp",
                        "480": "abc/480.webp",
                    },
                })
            await images.save(ready)
            assert.deepEqual(await images.findByOriginUrl(originUrl), ready)
            assert.deepEqual(
                [
                    ...(
                        await images.findByOriginUrls([
                            originUrl,
                            "https://nope",
                        ])
                    ).keys(),
                ],
                [originUrl],
            )
            assert.equal(
                await violation(
                    db.insert(schema.imageAssets).values({
                        originUrlHash: randomUUID(),
                        originUrl: `${originUrl}?ready`,
                        status: "ready",
                    }),
                ),
                "image_assets_ready_check",
            )
            assert.equal(
                await violation(
                    db.execute(
                        sql`update image_assets set status = 'archived' where origin_url = ${originUrl}`,
                    ),
                ),
                "image_assets_status_check",
            )
        })
    },
)

test(
    "Notify survives unsubscribe and resubscribe, and disable-all keeps Email choices",
    { skip },
    async () => {
        await withSeed(async ({ handle, userId, rssLink, postIds }) => {
            const subscriptions = new PostgresSubscriptionRepository(handle)
            const settings = new PostgresNotificationSettingsRepository(handle)
            const current = (await subscriptions.find(userId, rssLink))!
            assert.deepEqual(current.notifyPreference, {
                notify: false,
                email: false,
                push: false,
            })
            const own = (await settings.find(userId))!
            const turnedOn = current.changeNotify(
                { notify: true, push: true },
                own.channels,
            )
            await subscriptions.saveNotify(
                userId,
                rssLink,
                turnedOn.notifyPreference,
            )
            assert.deepEqual(
                (await subscriptions.listNotifyByLink(rssLink)).map(
                    (row) => row.userId,
                ),
                [userId],
            )
            assert.equal(await subscriptions.countNotify(userId), 1)

            await subscriptions.delete(userId, rssLink)
            assert.deepEqual(await subscriptions.listNotifyByLink(rssLink), [])
            await subscriptions.create(new Subscription({ userId, rssLink }))
            assert.deepEqual(
                (await subscriptions.find(userId, rssLink))?.notifyPreference,
                { notify: true, email: true, push: true },
            )

            assert.equal(await subscriptions.disableAllNotify(userId), 1)
            assert.deepEqual(
                (await subscriptions.find(userId, rssLink))?.notifyPreference,
                { notify: false, email: true, push: true },
            )

            // Unread total counts only active Subscriptions.
            const userPosts = new PostgresUserPostRepository(handle)
            await userPosts.addMissing(
                postIds.map(
                    (postId, index) =>
                        new UserPost({
                            userId,
                            postId,
                            rssLink,
                            readState: index === 0 ? "read" : "unread",
                        }),
                ),
            )
            assert.equal(await userPosts.countUnreadTotal(userId), 2)
            await subscriptions.delete(userId, rssLink)
            assert.equal(await userPosts.countUnreadTotal(userId), 0)
        })
    },
)

test(
    "notification settings round-trip through the user row",
    { skip },
    async () => {
        await withSeed(async ({ handle, userId, otherId }) => {
            const settings = new PostgresNotificationSettingsRepository(handle)
            const defaults = (await settings.find(userId))!
            assert.deepEqual(
                {
                    timezone: defaults.timezone,
                    email: defaults.emailEnabled,
                    digest: { ...defaults.digest },
                },
                {
                    timezone: null,
                    email: true,
                    digest: {
                        enabled: false,
                        frequency: "daily",
                        weekday: 5,
                        time: "12:00",
                        email: false,
                        push: false,
                    },
                },
            )
            const changed = defaults
                .changeTimezone("Europe/Berlin")
                .changeDigest({
                    enabled: true,
                    frequency: "weekly",
                    time: "08:30",
                    email: true,
                    push: true,
                })
                .changeChannels({ email: false, push: true })
            await settings.save(changed)
            assert.deepEqual(await settings.find(userId), changed)
            const enabled = (await settings.listDigestCandidates()).map(
                (row) => row.settings.userId,
            )
            assert.ok(enabled.includes(userId))
            assert.ok(!enabled.includes(otherId))
            assert.equal(await settings.find("missing-user"), null)
        })
    },
)

test("a re-crawled Post keeps its first discovery time", { skip }, async () => {
    await withSeed(async ({ handle, rssLink, postIds }) => {
        const posts = new PostgresPostRepository(handle)
        const [before] = await posts.listByIds([postIds[0]!])
        assert.ok(before?.discoveredAt)
        await posts.saveAll([new Post({ ...before, title: "Renamed" })])
        const [after] = await posts.listByIds([postIds[0]!])
        assert.equal(after?.title, "Renamed")
        assert.equal(
            after?.discoveredAt?.getTime(),
            before.discoveredAt.getTime(),
        )
        assert.equal(after?.rssLink, rssLink)
    })
})

test(
    "a Post id is unique across all Sources, so (user, post) identifies a new_post notification",
    { skip },
    async () => {
        await withSeed(async ({ db, postIds }) => {
            const otherSource = `https://example.com/${randomUUID()}/feed.xml`
            await db
                .insert(schema.sources)
                .values({ rssLink: otherSource, lastFetchAt: at })
            assert.equal(
                await violation(
                    db.insert(schema.posts).values({
                        id: postIds[0]!,
                        rssLink: otherSource,
                        title: "Same id, other Source",
                        link: "https://example.com/other",
                        pubDate: at,
                        content: "",
                        contentSnippet: "",
                        summary: "",
                    }),
                ),
                "posts_pkey",
            )
        })
    },
)
