import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq } from "drizzle-orm"
import { Digest } from "../domain/digests/digest.js"
import { Notification } from "../domain/notifications/notification.js"
import {
    NotSubscribed,
    Subscription,
} from "../domain/subscriptions/subscription.js"
import { MissingDigest } from "../domain/digests/digest.js"
import { User, MissingUser } from "../domain/users/user.js"
import { PostgresAccountDataStore } from "../infrastructure/accounts/postgresAccountDataStore.js"
import * as schema from "../infrastructure/db/schema.js"
import { PostgresDigestRepository } from "../infrastructure/digests/postgresDigestRepository.js"
import { PostgresEmailDeliveryRepository } from "../infrastructure/notifications/postgresEmailDeliveryRepository.js"
import { PostgresNotificationRepository } from "../infrastructure/notifications/postgresNotificationRepository.js"
import { PostgresNotificationSettingsRepository } from "../infrastructure/notifications/postgresNotificationSettingsRepository.js"
import { PostgresPostRepository } from "../infrastructure/posts/postgresPostRepository.js"
import { PostgresSourceRepository } from "../infrastructure/sources/postgresSourceRepository.js"
import { PostgresSubscriptionRepository } from "../infrastructure/subscriptions/postgresSubscriptionRepository.js"
import { PostgresTopicRepository } from "../infrastructure/topics/postgresTopicRepository.js"
import { PostgresUserPostRepository } from "../infrastructure/userPosts/postgresUserPostRepository.js"
import { postgresTestDatabase } from "../test/support/postgresTestDatabase.js"
import { readDigest } from "./digests/readDigests.js"
import { getTimeline } from "./timeline/getTimeline.js"
import { listPosts } from "./posts/postLists.js"
import {
    changeChannels,
    changeDigest,
    changeTimezone,
    listSubscriptionNotify,
} from "./settings/notificationSettings.js"
import { subscribeToSource } from "./subscriptions/subscribeToSource.js"
import {
    announceNotifications,
    recordSourceNotifications,
} from "./notifications/createNotification.js"
import {
    listNotificationFeed,
    markNotificationRead,
    readNotificationForOpenedPost,
} from "./notifications/notificationFeed.js"
import { waitingEmails } from "../test/support/deliveryFixtures.js"
import { bullmqEmailDeliveryQueue } from "../infrastructure/delivery/bullmqEmailQueue.js"
import { testQueues } from "../test/support/testQueues.js"
import { featuresOff } from "../test/support/featuresOff.js"

const queries: string[] = []
const { connect, skip } = postgresTestDatabase((query) => queries.push(query))
const now = new Date("2026-11-24T12:00:00.000Z")

async function seed() {
    const { db, handle } = await connect()
    const userId = randomUUID()
    const otherId = randomUUID()
    const postId = randomUUID()
    const rssLink = `https://example.test/${postId}`
    await db.insert(schema.users).values(
        [userId, otherId].map((id) => ({
            id,
            email: `${id}@example.test`,
            createdAt: now,
        })),
    )
    await db.insert(schema.sources).values({ rssLink, lastFetchAt: now })
    await db.insert(schema.posts).values({
        id: postId,
        rssLink,
        title: "Post",
        link: rssLink,
        pubDate: null,
        content: "",
        contentSnippet: "",
        summary: "",
    })
    return {
        ...featuresOff,
        db,
        handle,
        userId,
        otherId,
        postId,
        rssLink,
        digests: new PostgresDigestRepository(handle),
        posts: new PostgresPostRepository(handle),
        sources: new PostgresSourceRepository(handle),
        notifications: new PostgresNotificationRepository(handle),
        userPosts: new PostgresUserPostRepository(handle),
        subscriptions: new PostgresSubscriptionRepository(handle),
        topics: new PostgresTopicRepository(handle),
        notificationSettings: new PostgresNotificationSettingsRepository(
            handle,
        ),
        emailDeliveries: new PostgresEmailDeliveryRepository(handle),
    }
}

test(
    "Digest previews use two statements regardless of page size and keep ownership and cursors",
    { skip },
    async () => {
        const w = await seed()
        const entries = Array.from({ length: 20 }, (_, index) => ({
            id: randomUUID(),
            userId: w.userId,
            frequency: "daily",
            periodStart: new Date(+now + index * 60_000),
            periodEnd: new Date(+now + (index + 1) * 60_000),
        }))
        await w.db.insert(schema.digests).values(entries)
        await w.db.insert(schema.digestPosts).values(
            entries.map(({ id }) => ({
                digestId: id,
                postId: w.postId,
                rssLink: w.rssLink,
                position: 0,
            })),
        )
        const hidden = new Digest({
            id: randomUUID(),
            userId: w.otherId,
            frequency: "daily",
            periodStart: now,
            periodEnd: new Date(+now + 60_000),
            createdAt: now,
            posts: [{ postId: w.postId, rssLink: w.rssLink }],
        })
        await w.digests.create(hidden)
        await w.notifications.createMany(
            [...entries, hidden].map(
                ({ id, periodEnd }) =>
                    new Notification({
                        id: randomUUID(),
                        userId: w.userId,
                        target: {
                            type: "digest",
                            digestId: id,
                            postCount: 1,
                            titles: ["Post"],
                        },
                        createdAt:
                            id === hidden.id
                                ? new Date(+now + 30 * 60_000)
                                : periodEnd,
                    }),
            ),
        )
        const deps = { ...w, now: () => now, events: { async publish() {} } }
        await w.notificationSettings.patch(w.userId, {
            digest: { enabled: true },
        })
        await w.notificationSettings.patch(w.otherId, {
            digest: { enabled: true },
        })
        queries.length = 0
        const candidates = await w.notificationSettings.listDigestCandidates()
        assert.equal(queries.length, 1)
        assert.deepEqual(
            candidates.find(({ settings }) => settings.userId === w.userId)
                ?.latestPeriodEnd,
            entries.at(-1)?.periodEnd,
        )
        assert.deepEqual(
            candidates.find(({ settings }) => settings.userId === w.otherId)
                ?.latestPeriodEnd,
            hidden.periodEnd,
        )

        queries.length = 0
        const first = await listNotificationFeed(deps, w.userId, { limit: 1 })
        assert.equal(queries.length, 2)
        assert.equal(first.items.length, 0)
        assert.ok(first.nextCursor)

        queries.length = 0
        const rest = await listNotificationFeed(deps, w.userId, {
            limit: 20,
            cursor: first.nextCursor,
        })
        assert.equal(queries.length, 2)
        assert.ok(queries.every((query) => !query.includes("digest_posts")))
        assert.deepEqual(
            rest.items.flatMap((item) =>
                item.type === "digest" ? [item.digest.id] : [],
            ),
            entries.toReversed().map(({ id }) => id),
        )
        assert.equal(rest.nextCursor, null)
    },
)

test(
    "Notification reads have constant query counts and preserve the first read timestamp",
    { skip },
    async () => {
        const w = await seed()
        const notification = new Notification({
            id: randomUUID(),
            userId: w.userId,
            target: { type: "new_post", postId: w.postId, rssLink: w.rssLink },
            createdAt: now,
        })
        await w.notifications.create(notification)
        let published = 0
        const deps = {
            ...w,
            now: () => now,
            events: {
                async publish() {
                    published++
                },
            },
        }

        queries.length = 0
        const marked = await markNotificationRead(
            deps,
            w.userId,
            notification.id,
        )
        assert.equal(queries.length, 2)
        assert.equal(marked.unreadCount, 0)
        assert.equal(+marked.notification.readAt!, +now)

        queries.length = 0
        const repeated = await markNotificationRead(
            { ...deps, now: () => new Date(+now + 1) },
            w.userId,
            notification.id,
        )
        assert.equal(queries.length, 2)
        assert.equal(+repeated.notification.readAt!, +now)
        assert.equal(published, 1)

        queries.length = 0
        await assert.rejects(
            markNotificationRead(deps, w.otherId, notification.id),
            { message: "This notification does not exist" },
        )
        assert.equal(queries.length, 1)
        queries.length = 0
        assert.deepEqual(
            await readNotificationForOpenedPost(deps, w.userId, w.postId),
            { marked: 0 },
        )
        assert.equal(queries.length, 1)
        await w.db
            .update(schema.notifications)
            .set({ readAt: null })
            .where(eq(schema.notifications.id, notification.id))
        published = 0
        const racing = await Promise.all([
            markNotificationRead(deps, w.userId, notification.id),
            markNotificationRead(
                { ...deps, now: () => new Date(+now + 1) },
                w.userId,
                notification.id,
            ),
        ])
        assert.deepEqual(
            racing[0].notification.readAt,
            racing[1].notification.readAt,
        )
        assert.equal(published, 1)
    },
)

test(
    "subscribing stays scoped and concurrent UserPost toggles compose",
    { skip },
    async () => {
        const w = await seed()
        const deps = {
            ...w,
            transaction: w.handle.transaction.bind(w.handle),
            sourceLinks: { resolve: async (link: string) => link },
        }
        await assert.rejects(
            subscribeToSource(
                { userId: randomUUID(), rawRssLink: w.rssLink },
                deps,
            ),
            MissingUser,
        )
        await subscribeToSource(
            { userId: w.userId, rawRssLink: w.rssLink },
            deps,
        )
        assert.equal(
            (await w.userPosts.find(w.userId, w.postId))?.readState,
            "read",
        )
        assert.equal(await w.userPosts.find(w.otherId, w.postId), null)

        const feed = {
            userId: w.userId,
            scope: { list: "subscription" as const, rssLink: w.rssLink },
            page: { limit: 50 },
        }
        queries.length = 0
        const firstPage = await listPosts(feed, deps)
        assert.equal(firstPage.items.length, 1)
        // The Subscription check, the database clock (the Mark all as read
        // cutoff), the page and the two counts of a first page.
        assert.equal(queries.length, 5)

        queries.length = 0
        const toggled = await Promise.all([
            w.userPosts.toggle(w.userId, w.postId, "read"),
            w.userPosts.toggle(w.userId, w.postId, "read"),
            w.userPosts.toggle(w.userId, w.postId, "favorite", now),
            w.userPosts.toggle(w.userId, w.postId, "later", now),
            w.userPosts.toggle(w.otherId, w.postId, "read"),
        ])
        // One upsert each; the read toggle that ends at the default state (if
        // it ran before the Favorite and Later) also deletes the row.
        assert.ok(
            queries.length === 5 || queries.length === 6,
            `${queries.length} statements`,
        )
        assert.deepEqual(
            toggled
                .slice(0, 2)
                .map((row) => row?.readState)
                .sort(),
            ["read", "unread"],
        )
        assert.equal(toggled[4], null)
        const final = await w.userPosts.find(w.userId, w.postId)
        assert.equal(final?.readState, "read")
        assert.deepEqual(final?.favoriteAt, now)
        assert.deepEqual(final?.laterAt, now)

        await w.subscriptions.delete(w.userId, w.rssLink)
        await assert.rejects(listPosts(feed, deps), NotSubscribed)
        const favoritesOf = (userId: string) =>
            listPosts(
                { userId, scope: { list: "favorite" }, page: { limit: 50 } },
                deps,
            )
        queries.length = 0
        const favorites = (await favoritesOf(w.userId)).items
        assert.equal(queries.length, 4)
        assert.equal(favorites[0]?.postId, w.postId)
        assert.equal(favorites[0]?.subscribed, false)
        assert.deepEqual((await favoritesOf(w.otherId)).items, [])
    },
)

test(
    "a crawl batches writes and badge counts while retrying existing deliveries",
    { skip },
    async () => {
        const w = await seed()
        const readers = [w.userId, w.otherId]
        const subscriptions = readers.map(
            (userId) =>
                new Subscription({
                    userId,
                    rssLink: w.rssLink,
                    notify: true,
                    notifyEmail: true,
                }),
        )
        let unreadEvents = 0
        const queues = await testQueues()
        const deps = {
            ...w,
            transaction: w.handle.transaction.bind(w.handle),
            events: {
                async publish(name: string) {
                    if (name === "unread.changed") unreadEvents++
                },
            },
            emailQueue: bullmqEmailDeliveryQueue(queues.jobs),
            pushDevices: featuresOff.pushDevices,
            pushQueue: featuresOff.pushQueue,
            log: { warn() {}, info() {} },
            now: () => now,
        }
        const input = subscriptions.map((subscription) => ({
            subscription,
            target: {
                type: "new_post" as const,
                postId: w.postId,
                rssLink: w.rssLink,
            },
        }))
        queries.length = 0
        const records = await deps.transaction(() =>
            recordSourceNotifications(deps, input),
        )
        assert.equal(
            queries.filter((query) => !/^(begin|commit)$/i.test(query)).length,
            3,
        )
        assert.ok(
            records.every(
                (record) =>
                    record.created && record.delivery?.status === "pending",
            ),
        )

        queries.length = 0
        await announceNotifications(deps, records)
        assert.equal(queries.length, 1)
        assert.equal(unreadEvents, 2)
        const enqueued = await waitingEmails(queues)
        assert.equal(enqueued.length, 2)

        const retry = await deps.transaction(() =>
            recordSourceNotifications(deps, input),
        )
        assert.deepEqual(
            retry.map((record) => record.delivery?.id),
            enqueued,
        )
        assert.ok(retry.every((record) => !record.created))
    },
)

test(
    "independent settings writes do not overwrite one another",
    { skip },
    async () => {
        const w = await seed()
        const deps = { settings: w.notificationSettings }
        queries.length = 0
        await Promise.all([
            changeTimezone(
                { userId: w.userId, timezone: "Europe/Ljubljana" },
                deps,
            ),
            changeChannels({ userId: w.userId, email: false }, deps),
            changeDigest(
                { userId: w.userId, change: { enabled: true, email: true } },
                deps,
            ),
        ])
        // Each write reads the stored settings it is validated against, then
        // updates only its own columns.
        assert.equal(queries.length, 6)
        const final = await w.notificationSettings.find(w.userId)
        assert.equal(final?.timezone, "Europe/Ljubljana")
        assert.equal(final?.emailEnabled, false)
        assert.equal(final?.digest.email, true)
        assert.equal(final?.digest.enabled, true)
    },
)

test(
    "Digest detail reads owned ordered Posts and current state in one statement",
    { skip },
    async () => {
        const w = await seed()
        const id = randomUUID()
        const nextPostId = randomUUID()
        const unreadPostId = randomUUID()
        await w.db.insert(schema.posts).values(
            [nextPostId, unreadPostId].map((id) => ({
                id,
                rssLink: w.rssLink,
                title: "Undecorated",
                link: w.rssLink,
                pubDate: null,
                content: "",
                contentSnippet: "",
                summary: "",
            })),
        )
        await w.db.insert(schema.userPosts).values([
            {
                userId: w.userId,
                rssLink: w.rssLink,
                postId: w.postId,
                readState: "unread",
                favoriteAt: now,
            },
            {
                userId: w.otherId,
                rssLink: w.rssLink,
                postId: nextPostId,
                readState: "unread",
                laterAt: now,
            },
            {
                userId: w.userId,
                rssLink: w.rssLink,
                postId: unreadPostId,
                readState: "unread",
            },
        ])
        await w.digests.create(
            new Digest({
                id,
                userId: w.userId,
                frequency: "daily",
                createdAt: now,
                periodStart: new Date(+now - 86_400_000),
                periodEnd: now,
                posts: [nextPostId, w.postId, unreadPostId].map((postId) => ({
                    postId,
                    rssLink: w.rssLink,
                })),
            }),
        )
        queries.length = 0
        const result = await readDigest({ userId: w.userId, digestId: id }, w)
        assert.equal(queries.length, 1)
        assert.equal(result.unreadCount, 2)
        assert.equal(result.groups[0]?.source?.rssLink, w.rssLink)
        assert.deepEqual(
            result.groups[0]?.posts.map(
                ({ post, read, favoriteAt, laterAt }) => [
                    post.id,
                    read,
                    favoriteAt,
                    laterAt,
                ],
            ),
            [
                [nextPostId, true, undefined, undefined],
                [w.postId, false, now, undefined],
                [unreadPostId, false, undefined, undefined],
            ],
        )
        await assert.rejects(
            readDigest({ userId: w.otherId, digestId: id }, w),
            MissingDigest,
        )
    },
)

test(
    "Subscription reads filter retained rows and export skips the erasure scope query",
    { skip },
    async () => {
        const w = await seed()
        const retainedLink = `${w.rssLink}/retained`
        await w.db
            .insert(schema.sources)
            .values({ rssLink: retainedLink, lastFetchAt: now })
        await w.db.insert(schema.subscriptions).values([
            { userId: w.userId, rssLink: w.rssLink, subscribedAt: now },
            {
                userId: w.userId,
                rssLink: retainedLink,
                subscribedAt: now,
                removedAt: now,
            },
            { userId: w.otherId, rssLink: retainedLink, subscribedAt: now },
        ])
        queries.length = 0
        assert.deepEqual(
            await w.subscriptions.listActiveLinks([w.userId, w.otherId]),
            new Map([
                [w.userId, new Set([w.rssLink])],
                [w.otherId, new Set([retainedLink])],
            ]),
        )
        assert.equal(queries.length, 1)
        queries.length = 0
        const settings = await listSubscriptionNotify(w.userId, w)
        assert.deepEqual(
            settings.map(({ rssLink }) => rssLink),
            [w.rssLink],
        )
        assert.equal(queries.length, 1)
        queries.length = 0
        const timeline = await getTimeline({ userId: w.userId }, w)
        assert.deepEqual(
            timeline.map(({ rssLink, postCount }) => [rssLink, postCount]),
            [[w.rssLink, 1]],
        )
        assert.equal(queries.length, 3)

        queries.length = 0
        const exported = await new PostgresAccountDataStore(w.handle).collect(
            new User({
                id: w.userId,
                email: `${w.userId}@example.test`,
                createdAt: now,
            }),
        )
        // One query per exported section (browsers for Push made it eleven).
        assert.equal(queries.length, 11)
        assert.equal(exported.subscriptions?.length, 2)
        assert.equal(exported.sources?.length, 2)
    },
)
