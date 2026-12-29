import assert from "node:assert/strict"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { youtubeFeedLink } from "../../domain/sources/sourceLink.js"
import { testUser } from "../support/testUser.js"
import { hoursAfter, PAST, source, storageScenario } from "./storageScenario.js"

const channel = (letter: string) => youtubeFeedLink(`UC${letter.repeat(22)}`)
const keys = (rssLink: string) => ({
    rssLink,
    address: `address of ${rssLink}`,
    secret: "secret",
})

storageScenario(
    "leases follow who follows: only channels, ending with the last reader and back with the next",
    async ({ open, id }) => {
        const [ada, a, b] = [id("ada"), channel("a"), channel("b")]
        const list = "https://www.youtube.com/feeds/videos.xml?playlist_id=PLx"
        const others = [list, "https://blog.example/feed"]
        const { noticeLeases, subscriptions } = await open({
            users: [testUser(ada)],
            sources: [a, b, channel("c"), ...others].map(source),
            subscriptions: [a, b, ...others].map(
                (rssLink) => new Subscription({ userId: ada, rssLink }),
            ),
        })
        assert.deepEqual(await noticeLeases.listWithout(10), [a, b])
        assert.deepEqual(await noticeLeases.listWithout(1), [a])
        await noticeLeases.add([keys(a), keys(b)], PAST)
        assert.deepEqual(await noticeLeases.listWithout(10), [])
        // One that exists stays as it is.
        await noticeLeases.add([{ ...keys(a), secret: "other" }], PAST)
        assert.equal((await noticeLeases.find(a))?.secret, "secret")

        await noticeLeases.asked(a, PAST, hoursAfter(PAST, 9))
        await noticeLeases.asked(b, PAST, hoursAfter(PAST, 9))
        await noticeLeases.matchFollowers(PAST)
        assert.deepEqual(await noticeLeases.listDue(PAST, 10), [])

        await subscriptions.delete(ada, a)
        await noticeLeases.matchFollowers(PAST)
        const due = await noticeLeases.listDue(PAST, 10)
        assert.deepEqual(
            due.map(({ rssLink, ending }) => [rssLink, ending]),
            [[a, true]],
        )
        await subscriptions.create(
            new Subscription({ userId: ada, rssLink: a }),
        )
        await noticeLeases.matchFollowers(PAST)
        assert.equal((await noticeLeases.find(a))?.ending, false)
        await noticeLeases.remove(a)
        assert.equal(await noticeLeases.find(a), undefined)
    },
)

storageScenario(
    "a lease keeps its times and is found by its address",
    async ({ open }) => {
        const [a, b] = [channel("a"), channel("b")]
        const { noticeLeases } = await open()
        await noticeLeases.add([keys(b)], hoursAfter(PAST, 1))
        await noticeLeases.add([keys(a)], hoursAfter(PAST, 2))
        const due = async (hours: number, limit = 10) =>
            (await noticeLeases.listDue(hoursAfter(PAST, hours), limit)).map(
                ({ rssLink }) => rssLink,
            )
        assert.deepEqual(await due(0), [])
        assert.deepEqual(await due(2), [b, a])
        assert.deepEqual(await due(2, 1), [b])

        const [until, noticedAt] = [hoursAfter(PAST, 240), hoursAfter(PAST, 3)]
        await noticeLeases.asked(a, PAST, hoursAfter(PAST, 1))
        await noticeLeases.confirmed(a, until, hoursAfter(PAST, 150))
        await noticeLeases.noticed(a, noticedAt)
        assert.deepEqual(await noticeLeases.findByAddress(keys(a).address), {
            ...keys(a),
            askedAt: PAST,
            leaseUntil: until,
            noticedAt,
            ending: false,
        })
        assert.deepEqual(await due(149), [b])
        assert.equal(await noticeLeases.findByAddress("another"), undefined)
        await noticeLeases.ended(a, PAST)
        assert.equal((await noticeLeases.find(a))?.leaseUntil, undefined)
    },
)
