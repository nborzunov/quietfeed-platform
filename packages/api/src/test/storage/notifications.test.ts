import assert from "node:assert/strict"
import { Digest } from "../../domain/digests/digest.js"
import { EmailDelivery } from "../../domain/notifications/emailDelivery.js"
import { Notification } from "../../domain/notifications/notification.js"
import { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import { InvalidPageCursor } from "../../domain/pagination.js"
import { testUser } from "../support/testUser.js"
import {
    hoursAfter,
    PAST,
    post,
    source,
    storageScenario,
    type Scenario,
} from "./storageScenario.js"

/** Ada has three new-Post Notifications, an hour apart; Grace has one. */
async function inbox({ open, id, link }: Scenario) {
    const [ada, grace] = [id("ada"), id("grace")]
    const rssLink = link("news")
    const names = ["a", "b", "c"]
    const storage = await open({
        users: [testUser(ada), testUser(grace)],
        sources: [source(rssLink)],
        posts: names.map((name) => post(id(name), rssLink)),
    })
    const newPost = (userId: string, name: string, hours: number) =>
        new Notification({
            id: `${userId}-${name}`,
            userId,
            target: { type: "new_post", postId: id(name), rssLink },
            createdAt: hoursAfter(PAST, hours),
        })
    await storage.notifications.createMany([
        ...names.map((name, hours) => newPost(ada, name, hours)),
        newPost(grace, "a", 0),
    ])
    return { storage, ada, grace, newPost }
}

storageScenario(
    "unread Notification counts leave out read ones, for each reader",
    async (scenario) => {
        const { storage, ada, grace } = await inbox(scenario)
        const { notifications } = storage
        await notifications.markRead(ada, `${ada}-a`, PAST)
        assert.deepEqual(
            await notifications.countUnreadByUsers([ada, grace]),
            new Map([
                [ada, { unreadCount: 2, unreadSequence: 2 }],
                [grace, { unreadCount: 1, unreadSequence: 1 }],
            ]),
        )
        assert.deepEqual(await notifications.countUnread(ada), {
            unreadCount: 2,
            unreadSequence: 2,
        })

        assert.equal(await notifications.markAllRead(ada, PAST), 2)
        assert.deepEqual(
            await notifications.countUnreadByUsers([ada, grace]),
            new Map([
                [ada, { unreadCount: 0, unreadSequence: 3 }],
                [grace, { unreadCount: 1, unreadSequence: 1 }],
            ]),
        )
    },
)

storageScenario(
    "only a change to a reader's Notifications raises their sequence number, once, with the change",
    async (scenario) => {
        const { storage, ada, grace, newPost } = await inbox(scenario)
        const { notifications } = storage
        const sequence = async (userId = ada) =>
            (await notifications.countUnread(userId)).unreadSequence
        assert.equal(await sequence(scenario.id("nobody")), 0)
        assert.equal(await sequence(), 1)

        await notifications.markPostRead(ada, scenario.id("a"), PAST)
        assert.equal(await sequence(), 2)
        // Nothing to mark, a duplicate, and a change that is undone.
        await notifications.markPostRead(ada, scenario.id("a"), PAST)
        await notifications.markRead(ada, `${ada}-a`, PAST)
        await notifications.create(newPost(ada, "b", 5))
        await assert.rejects(
            storage.transaction(async () => {
                await notifications.markAllRead(ada, PAST)
                throw new Error("undone")
            }),
            /undone/,
        )
        assert.deepEqual(await notifications.countUnread(ada), {
            unreadCount: 2,
            unreadSequence: 2,
        })
        await notifications.markRead(ada, `${ada}-b`, PAST)
        await notifications.markAllRead(ada, PAST)
        assert.equal(await sequence(), 4)
        assert.equal(await sequence(grace), 1)
    },
)

storageScenario(
    "a change waits for the reader's earlier one, so a later number never has an older count",
    async (scenario) => {
        const { storage, ada, newPost } = await inbox(scenario)
        const { notifications } = storage
        await storage.posts.saveAll([
            post(scenario.id("d"), scenario.link("news")),
        ])
        const created = Promise.withResolvers<void>()
        const commit = Promise.withResolvers<void>()
        const creating = storage.transaction(async () => {
            await notifications.create(newPost(ada, "d", 9))
            created.resolve()
            await commit.promise
        })
        await created.promise
        let marked = false
        const marking = notifications
            .markRead(ada, `${ada}-a`, PAST)
            .then(() => (marked = true))
        await new Promise((resolve) => setTimeout(resolve, 100))
        assert.equal(marked, false)
        // Neither change shows yet: not in the count, not in the number.
        assert.deepEqual(await notifications.countUnread(ada), {
            unreadCount: 3,
            unreadSequence: 1,
        })
        commit.resolve()
        await Promise.all([creating, marking])
        assert.deepEqual(await notifications.countUnread(ada), {
            unreadCount: 3,
            unreadSequence: 3,
        })
    },
)

storageScenario(
    "counts read while Notifications change concurrently: one number, one count",
    async (scenario) => {
        const { storage, ada, grace, newPost } = await inbox(scenario)
        const { notifications } = storage
        const names = Array.from({ length: 12 }, (_, index) => `new-${index}`)
        await storage.posts.saveAll(
            names.map((name) => post(scenario.id(name), scenario.link("news"))),
        )
        const seen = new Map<number, number>()
        const read = async () => {
            const count = await notifications.countUnread(ada)
            const same = seen.get(count.unreadSequence) ?? count.unreadCount
            assert.equal(count.unreadCount, same)
            seen.set(count.unreadSequence, same)
        }
        await Promise.all(
            names.flatMap((name, index) => {
                // Two readers in either order: no crawl waits for another forever.
                const readers = index % 2 ? [ada, grace] : [grace, ada]
                return [
                    notifications.createMany(
                        readers.map((userId) => newPost(userId, name, index)),
                    ),
                    read(),
                    index % 3
                        ? notifications.markPostRead(
                              ada,
                              scenario.id(names[index - 1]!),
                              PAST,
                          )
                        : notifications.markAllRead(ada, PAST),
                    read(),
                ]
            }),
        )
        await notifications.markAllRead(ada, PAST)
        await read()
        const latest = Math.max(...seen.keys())
        assert.equal(seen.get(latest), 0)
    },
)

storageScenario(
    "Notifications page newest first, and only a cursor from a page is accepted",
    async (scenario) => {
        const { storage, ada, grace, newPost } = await inbox(scenario)
        const { notifications } = storage
        const page = async (userId: string, cursor?: string) => {
            const { items, nextCursor } = await notifications.listByUser(
                userId,
                { limit: 2, cursor },
            )
            return { ids: items.map((item) => item.id), nextCursor }
        }
        const first = await page(ada)
        assert.deepEqual(first.ids, [`${ada}-c`, `${ada}-b`])
        // One that arrives between two pages neither repeats nor hides any.
        await storage.posts.saveAll([
            post(scenario.id("d"), scenario.link("news")),
        ])
        await notifications.create(newPost(ada, "d", 9))
        assert.deepEqual(await page(ada, first.nextCursor!), {
            ids: [`${ada}-a`],
            nextCursor: null,
        })
        assert.deepEqual(await page(grace), {
            ids: [`${grace}-a`],
            nextCursor: null,
        })
        await assert.rejects(page(ada, "garbage"), InvalidPageCursor)
    },
)

storageScenario(
    "a Notification is created once per reader and needs what it points at",
    async (scenario) => {
        const { storage, ada, grace, newPost } = await inbox(scenario)
        const { notifications } = storage
        const again = new Notification({
            ...newPost(ada, "a", 5),
            id: scenario.id("again"),
        })
        const record = await notifications.create(again)
        assert.deepEqual(
            [record.created, record.notification.id],
            [false, `${ada}-a`],
        )
        await assert.rejects(notifications.create(newPost(ada, "nowhere", 1)))
        await assert.rejects(
            notifications.create(newPost(scenario.id("nobody"), "a", 1)),
        )
        assert.equal(await notifications.findById(grace, `${ada}-a`), null)
        assert.equal(
            await notifications.markRead(grace, `${ada}-a`, PAST),
            null,
        )
        assert.equal((await notifications.countUnread(ada)).unreadCount, 3)
    },
)

storageScenario(
    "a Digest exists once per period; history pages newest period first",
    async (scenario) => {
        const { storage, ada, grace } = await inbox(scenario)
        const { id, link } = scenario
        const { digests } = storage
        const digest = (
            name: string,
            day: number,
            userId = ada,
            postId = id("a"),
        ) =>
            new Digest({
                id: id(name),
                userId,
                frequency: "daily",
                periodStart: hoursAfter(PAST, day * 24),
                periodEnd: hoursAfter(PAST, (day + 1) * 24),
                createdAt: PAST,
                posts: [{ postId, rssLink: link("news") }],
            })
        for (const [name, day] of [
            ["d1", 1],
            ["d3", 3],
            ["d2", 2],
        ] as const)
            assert.equal(await digests.create(digest(name, day)), true)
        assert.equal(await digests.create(digest("again", 2)), false)
        assert.equal(await digests.create(digest("hers", 2, grace)), true)
        await assert.rejects(
            digests.create(digest("orphan", 4, ada, id("nowhere"))),
        )
        await assert.rejects(digests.create(digest("lost", 4, id("nobody"))))

        const page = async (cursor?: string) => {
            const { items, nextCursor } = await digests.listByUser(ada, {
                limit: 2,
                cursor,
            })
            return { ids: items.map((item) => item.id), nextCursor }
        }
        const first = await page()
        assert.deepEqual(first.ids, [id("d3"), id("d2")])
        assert.deepEqual(await page(first.nextCursor!), {
            ids: [id("d1")],
            nextCursor: null,
        })
        await assert.rejects(page("garbage"), InvalidPageCursor)
        assert.equal((await digests.findLatest(ada))?.id, id("d3"))
        assert.equal(await digests.findById(ada, id("hers")), null)
    },
)

storageScenario(
    "settings belong to a stored user: saving another's stores nothing",
    async (scenario) => {
        const { storage, ada } = await inbox(scenario)
        const { notificationSettings } = storage
        const nobody = scenario.id("nobody")
        const daily = (userId: string) =>
            NotificationSettings.defaults(userId).changeDigest({
                enabled: true,
            })
        await notificationSettings.save(daily(ada))
        await notificationSettings.save(daily(nobody))
        assert.equal(await notificationSettings.find(nobody), null)
        assert.equal(await notificationSettings.patch(nobody, {}), null)
        assert.deepEqual(
            await notificationSettings.listByUserIds([ada, nobody]),
            [daily(ada)],
        )
        const candidates = await notificationSettings.listDigestCandidates()
        assert.deepEqual(
            candidates.filter(({ settings }) =>
                [ada, nobody].includes(settings.userId),
            ),
            [{ settings: daily(ada), latestPeriodEnd: null }],
        )
    },
)

storageScenario(
    "an email is queued once per Notification, and one run at a time claims it",
    async (scenario) => {
        const { storage, ada } = await inbox(scenario)
        const { emailDeliveries } = storage
        const delivery = (name: string, notificationId: string) =>
            new EmailDelivery({
                id: scenario.id(name),
                userId: ada,
                target: { kind: "notification", notificationId },
                createdAt: PAST,
                updatedAt: PAST,
            })
        const first = delivery("first", `${ada}-a`)
        assert.equal((await emailDeliveries.enqueue(first)).created, true)
        const again = await emailDeliveries.enqueue(
            delivery("again", `${ada}-a`),
        )
        assert.deepEqual(
            [again.created, again.delivery.id],
            [false, scenario.id("first")],
        )
        await assert.rejects(
            emailDeliveries.enqueue(delivery("lost", scenario.id("nowhere"))),
        )

        const lease = 60_000
        const claimed = await emailDeliveries.claim(first, lease)
        assert.equal(claimed?.status, "sending")
        // Neither a run with the old state nor one inside the lease takes over.
        assert.equal(await emailDeliveries.claim(first, lease), null)
        assert.equal(await emailDeliveries.claim(claimed!, lease), null)

        const sent = claimed!.markSent(hoursAfter(PAST, 1))
        assert.equal(await emailDeliveries.transition(first, sent), false)
        assert.equal(await emailDeliveries.transition(claimed!, sent), true)
        assert.equal((await emailDeliveries.findById(first.id))?.status, "sent")
        assert.equal(await emailDeliveries.claim(sent, 0), null)
    },
)
