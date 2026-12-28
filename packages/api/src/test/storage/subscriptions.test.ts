import assert from "node:assert/strict"
import {
    AlreadySubscribed,
    NotSubscribed,
    Subscription,
} from "../../domain/subscriptions/subscription.js"
import { MissingUser, User } from "../../domain/users/user.js"
import { subscribeToSource } from "../../application/subscriptions/subscribeToSource.js"
import { Source } from "../../domain/sources/source.js"
import { featuresOff } from "../support/featuresOff.js"
import { replacing } from "../support/testStorage.js"
import { testUser } from "../support/testUser.js"
import { hoursAfter, PAST, source, storageScenario } from "./storageScenario.js"

const notifying = {
    notify: true,
    notifyEmail: true,
    notifyPush: true,
}

storageScenario(
    "the Notify count holds the reader's active Subscriptions only",
    async ({ open, id, link }) => {
        const [ada, grace] = [id("ada"), id("grace")]
        const [on, off, left] = [link("on"), link("off"), link("left")]
        const { subscriptions } = await open({
            users: [testUser(ada), testUser(grace)],
            sources: [on, off, left].map(source),
            subscriptions: [
                new Subscription({ userId: ada, rssLink: on, ...notifying }),
                new Subscription({ userId: ada, rssLink: off }),
                new Subscription({
                    userId: ada,
                    rssLink: left,
                    ...notifying,
                    removedAt: PAST,
                }),
                new Subscription({ userId: grace, rssLink: on, ...notifying }),
            ],
        })
        assert.equal(await subscriptions.countNotify(ada), 1)
        assert.deepEqual((await subscriptions.listNotifyByLink(left)).length, 0)
    },
)

storageScenario(
    "turning Source email off changes that reader's Subscription to that Source only, even an ended one",
    async ({ open, id, link }) => {
        const [ada, grace] = [id("ada"), id("grace")]
        const [first, second] = [link("first"), link("second")]
        const { subscriptions } = await open({
            users: [testUser(ada), testUser(grace)],
            sources: [first, second].map(source),
            subscriptions: [
                new Subscription({
                    userId: ada,
                    rssLink: first,
                    ...notifying,
                    removedAt: PAST,
                }),
                new Subscription({
                    userId: ada,
                    rssLink: second,
                    ...notifying,
                }),
                new Subscription({
                    userId: grace,
                    rssLink: first,
                    ...notifying,
                }),
            ],
        })
        await subscriptions.disableSourceEmail(ada, first)

        const preference = async (userId: string, rssLink: string) =>
            (await subscriptions.find(userId, rssLink))?.notifyPreference
        assert.deepEqual(await preference(grace, first), {
            notify: true,
            email: true,
            push: true,
        })
        assert.deepEqual(await preference(ada, second), {
            notify: true,
            email: true,
            push: true,
        })
        // Resubscribing keeps Notify on and Email off.
        await subscriptions.create(
            new Subscription({ userId: ada, rssLink: first }),
        )
        assert.deepEqual(await preference(ada, first), {
            notify: true,
            email: false,
            push: true,
        })
    },
)

storageScenario(
    "a Subscription needs its user and its Source, and exists once",
    async ({ open, id, link }) => {
        const ada = id("ada")
        const news = link("news")
        const { subscriptions } = await open({
            users: [testUser(ada)],
            sources: [source(news)],
        })
        const follow = (userId: string, rssLink: string) =>
            subscriptions.create(new Subscription({ userId, rssLink }))
        await assert.rejects(follow(id("nobody"), news), MissingUser)
        await assert.rejects(follow(ada, link("nowhere")))
        assert.deepEqual(await subscriptions.listByUser(ada), [])

        await follow(ada, news)
        await assert.rejects(follow(ada, news), AlreadySubscribed)
        assert.equal((await subscriptions.listByLink(news)).length, 1)
    },
)

storageScenario(
    "a Subscription starts with Notify off, and its choices outlive unsubscribing",
    async ({ open, id, link }) => {
        const ada = id("ada")
        const news = link("news")
        const { subscriptions } = await open({
            users: [testUser(ada)],
            sources: [source(news)],
        })
        const follow = () =>
            subscriptions.create(
                new Subscription({ userId: ada, rssLink: news, ...notifying }),
            )
        const preference = async () =>
            (await subscriptions.find(ada, news))?.notifyPreference
        assert.equal(await subscriptions.subscribedBefore(news), false)
        await follow()
        assert.deepEqual(await preference(), {
            notify: false,
            email: false,
            push: false,
        })

        await subscriptions.saveNotify(ada, news, { notify: true })
        await subscriptions.saveNotify(ada, news, { email: true })
        await subscriptions.saveNotify(ada, news, { push: true })
        const ended = await subscriptions.delete(ada, news)
        assert.ok(ended.removedAt)
        assert.equal(await subscriptions.find(ada, news), null)
        assert.equal(await subscriptions.subscribedBefore(news), true)
        await assert.rejects(subscriptions.delete(ada, news), NotSubscribed)
        await assert.rejects(
            subscriptions.saveNotify(ada, news, { notify: false }),
            NotSubscribed,
        )

        await follow()
        assert.deepEqual(await preference(), {
            notify: true,
            email: true,
            push: true,
        })
    },
)

storageScenario(
    "active Sources are listed per reader; one who follows nothing is left out",
    async ({ open, id, link }) => {
        const [ada, grace] = [id("ada"), id("grace")]
        const [news, left] = [link("news"), link("left")]
        const { subscriptions, sources } = await open({
            users: [testUser(ada), testUser(grace)],
            sources: [source(news), source(left)],
            subscriptions: [
                new Subscription({ userId: ada, rssLink: news }),
                new Subscription({
                    userId: ada,
                    rssLink: left,
                    removedAt: PAST,
                }),
                new Subscription({
                    userId: grace,
                    rssLink: left,
                    removedAt: PAST,
                }),
            ],
        })
        assert.deepEqual(
            await subscriptions.listActiveLinks([ada, grace]),
            new Map([[ada, new Set([news])]]),
        )
        const due = await sources.listDue(new Date(), {
            limit: 10,
            perSite: 10,
        })
        assert.deepEqual(
            due.map((row) => row.rssLink),
            [news],
        )
    },
)

storageScenario(
    "turning every Notify off also covers ended Subscriptions but counts active ones",
    async ({ open, id, link }) => {
        const [ada, grace] = [id("ada"), id("grace")]
        const [news, left] = [link("news"), link("left")]
        const { subscriptions } = await open({
            users: [testUser(ada), testUser(grace)],
            sources: [source(news), source(left)],
            subscriptions: [
                new Subscription({ userId: ada, rssLink: news, ...notifying }),
                new Subscription({
                    userId: ada,
                    rssLink: left,
                    ...notifying,
                    removedAt: PAST,
                }),
                new Subscription({
                    userId: grace,
                    rssLink: news,
                    ...notifying,
                }),
            ],
        })
        assert.equal(await subscriptions.disableAllNotify(ada), 1)
        assert.equal(await subscriptions.countNotify(grace), 1)
        await subscriptions.create(
            new Subscription({ userId: ada, rssLink: left }),
        )
        assert.deepEqual(
            (await subscriptions.find(ada, left))?.notifyPreference,
            { notify: false, email: true, push: true },
        )
    },
)

storageScenario("an email belongs to one user", async ({ open, id }) => {
    const ada = testUser(id("ada"))
    const { users } = await open({ users: [ada] })
    await assert.rejects(users.save(new User({ ...ada, id: id("second") })))
    await assert.rejects(
        users.save(new User({ ...ada, email: `new-${ada.email}` })),
    )
    assert.deepEqual(await users.findByEmail(ada.email), ada)
    assert.equal(await users.findById(id("second")), null)
})

storageScenario(
    "readers who subscribe to one quiet Source at the same moment all succeed, and it becomes due",
    async ({ open, id, link }) => {
        const users = Array.from({ length: 6 }, (_, n) => id(`reader${n}`))
        const quiet = link("quiet")
        const later = hoursAfter(new Date(), 9)
        const storage = await open({
            users: users.map((user) => testUser(user)),
            sources: [
                new Source({
                    rssLink: quiet,
                    lastFetchAt: PAST,
                    refreshState: { attemptAt: 1, dueAt: later.getTime() },
                }),
            ],
        })
        // Each has locked the Source before any goes on.
        const allLocked = Promise.withResolvers<void>()
        let locked = 0
        const sources = replacing(storage.sources, {
            async lockForSubscribe(rssLink) {
                const found = await storage.sources.lockForSubscribe(rssLink)
                locked += 1
                if (locked === users.length) allLocked.resolve()
                await allLocked.promise
                return found
            },
        })
        await Promise.all(
            users.map((userId) =>
                subscribeToSource(
                    { userId, rawRssLink: quiet },
                    {
                        ...featuresOff,
                        ...storage,
                        sources,
                        sourceLinks: { resolve: async (raw) => raw },
                    },
                ),
            ),
        )
        assert.equal(
            (await storage.subscriptions.audienceOf(quiet)).subscribers,
            6,
        )
        const { dueAt } = (await storage.sources.findByLink(quiet))!.refresh
            .state
        assert.ok(dueAt! <= Date.now())
    },
)

storageScenario(
    "a reader is subscribed, without an error, when the Source cannot be brought forward",
    async ({ open, id, link }) => {
        const ada = id("ada")
        const quiet = link("quiet")
        const storage = await open({
            users: [testUser(ada)],
            sources: [new Source({ rssLink: quiet, lastFetchAt: PAST })],
        })
        const sources = replacing(storage.sources, {
            async bringForward() {
                throw new Error("storage is busy")
            },
        })
        await subscribeToSource(
            { userId: ada, rawRssLink: quiet },
            {
                ...featuresOff,
                ...storage,
                sources,
                sourceLinks: { resolve: async (raw) => raw },
            },
        )
        assert.equal(
            (await storage.subscriptions.audienceOf(quiet)).subscribers,
            1,
        )
    },
)
