import assert from "node:assert/strict"
import { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import type { RefreshState } from "../../domain/sources/refreshPolicy.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { testPushDevice } from "../support/testPushDevice.js"
import { testUser } from "../support/testUser.js"
import { hoursAfter, PAST, source, storageScenario } from "./storageScenario.js"

storageScenario(
    "neighbours are readable when the last attempt of one tried lately worked",
    async ({ open, link }) => {
        const own = link("own")
        const pattern = `${link("a_b")}/*`
        const at = PAST.getTime()
        const tried = (rssLink: string, attemptAt: number, error?: string) =>
            new Source({
                rssLink,
                lastFetchAt: PAST,
                refreshState: { attemptAt, error },
            })
        const storage = await open({
            sources: [
                tried(own, at),
                // `_` is no wildcard, and a Source never tried says nothing.
                tried(`${link("axb")}/1`, at),
                source(`${link("a_b")}/new`),
            ],
        })
        const readable = (rssLink = own, since = at - 1) =>
            storage.sources.neighboursReadable(
                rssLink,
                [pattern],
                new Date(since),
            )
        assert.equal(await readable(), undefined)

        const failed = `${link("a_b")}/failed`
        await storage.sources.save(tried(failed, at, "Provider answered 403"))
        assert.equal(await readable(), false)
        assert.equal(await readable(failed), undefined)
        assert.equal(await readable(own, at), undefined)

        await storage.sources.save(tried(`${link("a_b")}/good`, at))
        assert.equal(await readable(), true)
    },
)

const NOW = hoursAfter(PAST, 48)
/** A Source that is due `hours` after `NOW`. */
const dueIn = (rssLink: string, hours: number, state: RefreshState = {}) =>
    new Source({
        rssLink,
        lastFetchAt: PAST,
        refreshState: { dueAt: hoursAfter(NOW, hours).getTime(), ...state },
    })
const followed = (userId: string, rssLinks: string[]) =>
    rssLinks.map((rssLink) => new Subscription({ userId, rssLink }))

storageScenario(
    "due Sources come longest overdue first, with an hour's head start for popular ones",
    async ({ open, id }) => {
        const ada = id("ada")
        const link = (name: string) => `https://${name}.example/feed`
        const links = ["later", "short", "popular", "long", "stopped"].map(link)
        const [later, short, popular, long, stopped] = links as [
            string,
            string,
            string,
            string,
            string,
        ]
        const { sources } = await open({
            users: [testUser(ada)],
            sources: [
                dueIn(later, 1),
                dueIn(short, -0.5),
                dueIn(popular, -0.1, { pace: "popular" }),
                dueIn(long, -3),
                dueIn(stopped, -9, { automaticFailures: 14 }),
                dueIn(link("unfollowed"), -9),
            ],
            subscriptions: followed(ada, links),
        })
        const due = await sources.listDue(NOW, {
            limit: 10,
            perSite: 10,
        })
        assert.deepEqual(
            due.map((row) => row.rssLink),
            [long, popular, short],
        )
    },
)

storageScenario(
    "due Sources of some platforms are given later times, each its own",
    async ({ open, id }) => {
        const ada = id("ada")
        const channels = Array.from(
            { length: 40 },
            (_, n) => `https://t.me/s/channel${n}`,
        )
        const site = "https://site.example/feed"
        const later = "https://t.me/s/later"
        const { sources } = await open({
            users: [testUser(ada)],
            sources: [
                ...[...channels, site].map((link) => dueIn(link, -1)),
                dueIn(later, 9),
            ],
            subscriptions: followed(ada, [...channels, site, later]),
        })
        const due = async (hours: number) =>
            (
                await sources.listDue(hoursAfter(NOW, hours), {
                    limit: 100,
                    perSite: 100,
                })
            ).map((row) => row.rssLink)
        await sources.postponeDue([], NOW, 3_600_000)
        assert.equal((await due(0)).length, 41)
        await sources.postponeDue(["telegram", "vimeo"], NOW, 3_600_000)
        assert.deepEqual(await due(0), [site])
        const halfway = (await due(0.5)).length
        assert.ok(halfway > 5 && halfway < 37, `${halfway} at once`)
        assert.equal((await due(1)).length, 41)
    },
)

storageScenario(
    "due Sources leave out waiting sites and hold a few of each",
    async ({ open, id }) => {
        const ada = id("ada")
        const many = [1, 2, 3].map((n) => `https://a${n}.bandcamp.com/music`)
        const waits = "https://waits.example/feed"
        const all = [...many, waits]
        const { sources, siteWaits } = await open({
            users: [testUser(ada)],
            sources: all.map((link) => dueIn(link, -1)),
            subscriptions: followed(ada, all),
        })
        await siteWaits.hold("waits.example", hoursAfter(NOW, 1))
        const due = (now: Date) =>
            sources.listDue(now, {
                limit: 10,
                perSite: 2,
            })
        assert.deepEqual(await due(NOW), [
            { rssLink: many[0], site: "bandcamp.com" },
            { rssLink: many[1], site: "bandcamp.com" },
        ])
        // The wait is over.
        assert.equal((await due(hoursAfter(NOW, 1))).length, 3)
    },
)

storageScenario(
    "a check brought forward is due then, and never moves later",
    async ({ open, id, link }) => {
        const ada = id("ada")
        const [night, soon, stopped] = [link("night"), link("soon"), link("no")]
        const { sources } = await open({
            users: [testUser(ada)],
            sources: [
                dueIn(night, 9),
                dueIn(soon, -1),
                dueIn(stopped, 9, { automaticFailures: 14 }),
            ],
        })
        await sources.bringForward([night, soon, stopped], NOW)
        const dueAt = async (rssLink: string) =>
            (await sources.findByLink(rssLink))?.refresh.state.dueAt
        assert.equal(await dueAt(night), NOW.getTime())
        assert.equal(await dueAt(soon), hoursAfter(NOW, -1).getTime())
        assert.equal(await dueAt(stopped), hoursAfter(NOW, 9).getTime())
    },
)

storageScenario(
    "a site's longest wait stays until it is over",
    async ({ open, id }) => {
        const { siteWaits } = await open()
        const site = id("site")
        assert.equal(await siteWaits.heldUntil(site, NOW), undefined)
        await siteWaits.hold(site, hoursAfter(NOW, 2))
        await siteWaits.hold(site, hoursAfter(NOW, 1))
        assert.deepEqual(
            await siteWaits.heldUntil(site, NOW),
            hoursAfter(NOW, 2),
        )
        assert.equal(
            await siteWaits.heldUntil(site, hoursAfter(NOW, 2)),
            undefined,
        )
    },
)

storageScenario(
    "a Source's audience is its active subscribers, their last visit and whether one gets emails",
    async ({ open, id, link }) => {
        const [ada, grace, left] = [id("ada"), id("grace"), id("left")]
        const news = link("news")
        const { users, subscriptions, notificationSettings } = await open({
            users: [ada, grace, left].map((user) => testUser(user)),
            sources: [source(news)],
            subscriptions: [
                ...followed(ada, [news]),
                new Subscription({
                    userId: grace,
                    rssLink: news,
                    notify: true,
                    notifyEmail: true,
                }),
                new Subscription({
                    userId: left,
                    rssLink: news,
                    removedAt: PAST,
                }),
            ],
        })
        const later = new Date(Date.now() + 5 * 60 * 60 * 1000)
        await users.recordActivity(grace, later)
        // Within the hour: not written again.
        await users.recordActivity(grace, new Date(later.getTime() + 1000))
        await users.recordActivity(left, new Date(later.getTime() + 9e9))
        assert.deepEqual(await subscriptions.audienceOf(news), {
            subscribers: 2,
            lastActiveAt: later,
            notified: true,
        })
        const settings = await notificationSettings.find(grace)
        await notificationSettings.save(
            new NotificationSettings({ ...settings!, emailEnabled: false }),
        )
        assert.equal((await subscriptions.audienceOf(news)).notified, false)
        assert.deepEqual(await subscriptions.audienceOf(link("nobody")), {
            subscribers: 0,
            lastActiveAt: undefined,
            notified: false,
        })
    },
)

storageScenario(
    "a reader who gets Digests by email counts as notified about every Source they follow",
    async ({ open, id, link }) => {
        const ada = id("ada")
        const news = link("news")
        const { subscriptions, notificationSettings } = await open({
            users: [testUser(ada)],
            sources: [source(news)],
            subscriptions: followed(ada, [news]),
        })
        const settings = (await notificationSettings.find(ada))!
        const notified = async (changed: NotificationSettings) => {
            await notificationSettings.save(changed)
            return (await subscriptions.audienceOf(news)).notified
        }
        const digests = settings.changeDigest({ enabled: true, email: true })
        assert.equal(await notified(digests), true)
        assert.equal(
            await notified(digests.changeChannels({ email: false })),
            false,
        )
        assert.equal(
            await notified(digests.changeDigest({ enabled: false })),
            false,
        )
        assert.equal(
            await notified(digests.changeDigest({ email: false })),
            false,
        )
    },
)

storageScenario(
    "a reader who gets Posts or Digests by push counts as notified while a browser is registered",
    async ({ open, id, link }) => {
        const ada = id("ada")
        const news = link("news")
        const { subscriptions, notificationSettings, pushDevices } = await open(
            {
                users: [testUser(ada)],
                sources: [source(news)],
                subscriptions: followed(ada, [news]),
            },
        )
        const notified = async (changed: NotificationSettings) => {
            await notificationSettings.save(changed)
            return (await subscriptions.audienceOf(news)).notified
        }
        const settings = (await notificationSettings.find(ada))!.changeChannels(
            { push: true },
        )
        const digests = settings.changeDigest({ enabled: true, push: true })
        assert.equal(await notified(digests), false)
        await pushDevices.save(testPushDevice({ userId: ada }))
        assert.equal(await notified(digests), true)
        assert.equal(await notified(settings), false)
        await subscriptions.saveNotify(ada, news, { notify: true, push: true })
        assert.equal(await notified(settings), true)
        assert.equal(
            await notified(settings.changeChannels({ push: false })),
            false,
        )
    },
)
