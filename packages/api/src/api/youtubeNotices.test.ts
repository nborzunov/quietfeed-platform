import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { test, type TestContext } from "node:test"
import { keepNoticeLeases } from "../application/sources/keepNoticeLeases.js"
import { refreshSource } from "../application/sources/refreshSource.js"
import type { FeedFetchOptions } from "../application/feeds/feedFetcher.js"
import { PlatformsOff } from "../domain/sources/platformsOff.js"
import type { RefreshState } from "../domain/sources/refreshPolicy.js"
import { Source } from "../domain/sources/source.js"
import { youtubeFeedLink } from "../domain/sources/sourceLink.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { YouTubeNoticeHub } from "../infrastructure/youtube/youtubeNoticeHub.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { featuresOff } from "../test/support/featuresOff.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { youtubeNoticeRoutes } from "./youtubeNotices.js"

const CHANNEL = "UCQXaIyeRqHjK9EK41b8J3yQ"
const LINK = youtubeFeedLink(CHANNEL)
const TOPIC = `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${CHANNEL}`
const START = new Date("2026-12-29T10:00:00Z")
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** A followed channel, its hub, and the app's own route, job and checks. */
async function followedChannel(
    t: TestContext,
    { state = {}, off = PlatformsOff.none, channels = 1 } = {} as {
        state?: RefreshState
        off?: PlatformsOff
        channels?: number
    },
) {
    const links = Array.from({ length: channels }, (_, n) =>
        n === 0 ? LINK : youtubeFeedLink(`UC${String(n).padStart(22, "0")}`),
    )
    const storage = await testStorage({
        users: [testUser("ada")],
        sources: links.map(
            (rssLink) =>
                new Source({
                    rssLink,
                    lastFetchAt: START,
                    refreshState: {
                        attemptAt: +START - HOUR,
                        dueAt: +START + 12 * HOUR,
                        ...state,
                    },
                }),
        ),
        subscriptions: links.map(
            (rssLink) => new Subscription({ userId: "ada", rssLink }),
        ),
    })
    let now = START
    const requests: URLSearchParams[] = []
    const hubState = { status: 202 }
    const hub = new YouTubeNoticeHub(
        "https://app.example/api",
        async (input, init) => {
            assert.equal(
                String(input),
                "https://pubsubhubbub.appspot.com/subscribe",
            )
            requests.push(new URLSearchParams(String(init?.body)))
            if (hubState.status === 0) throw new Error("no answer")
            return new Response(null, { status: hubState.status })
        },
    )
    const deps = { ...storage, hub }
    const app = await createRouteTestApp(
        t,
        youtubeNoticeRoutes(deps, () => now),
    )
    let key = 0
    const fetched: (FeedFetchOptions | undefined)[] = []
    const videos: string[] = ["old"]
    const during: { check?: () => Promise<unknown> } = {}
    const path = (request: URLSearchParams) =>
        new URL(request.get("hub.callback")!).pathname.replace("/api", "")
    const world = {
        storage,
        requests,
        hubState,
        fetched,
        videos,
        during,
        at: (time: number) => (now = new Date(+START + time)),
        keep: () =>
            keepNoticeLeases(
                {
                    ...deps,
                    platformsOff: off,
                    randomKey: () => `key${(key += 1)}`,
                    log: { warn() {} },
                },
                () => now,
            ),
        async question(query: Record<string, string> = {}, url?: string) {
            return app.inject({
                url: url ?? path(requests.at(-1)!),
                query: {
                    "hub.mode": requests.at(-1)?.get("hub.mode") ?? "subscribe",
                    "hub.topic": TOPIC,
                    "hub.challenge": "<b>123</b>",
                    "hub.lease_seconds": "864000",
                    ...query,
                },
            })
        },
        async notice(signature?: string, body = "<feed>any</feed>") {
            const request = requests[0]!
            const right = createHmac("sha1", request.get("hub.secret")!)
                .update(body)
                .digest("hex")
            return app.inject({
                method: "POST",
                url: path(request),
                headers: {
                    "content-type": "application/atom+xml",
                    ...(signature === "none"
                        ? {}
                        : { "x-hub-signature": signature ?? `sha1=${right}` }),
                },
                body,
            })
        },
        check: () =>
            refreshSource(
                LINK,
                {
                    ...featuresOff,
                    ...storage,
                    feeds: {
                        async fetch(_link, options) {
                            fetched.push(options)
                            await during.check?.()
                            return {
                                title: "Channel",
                                kind: "video",
                                fetchedAt: now,
                                items: videos.map((id) => ({
                                    id,
                                    title: id,
                                    link: `https://example.com/${id}`,
                                    pubDate: now.toISOString(),
                                    content: "",
                                    contentSnippet: "",
                                    summary: "",
                                })),
                            }
                        },
                    },
                },
                "automatic",
                now,
            ),
        source: async () => (await storage.sources.findByLink(LINK))!,
        /** Minutes after `START` at which the crawl checks the channel next. */
        async nextCheck() {
            const due = (await world.source()).nextCheckAt
            return due && (+due - +START) / MINUTE
        },
        async isDue() {
            const due = await storage.sources.listDue(now, {
                limit: 9,
                perSite: 9,
            })
            return due.some(({ rssLink }) => rssLink === LINK)
        },
        async lease() {
            await world.keep()
            assert.equal((await world.question()).statusCode, 200)
        },
    }
    return world
}

test("a followed channel is asked for, and only that request is confirmed", async (t) => {
    const world = await followedChannel(t)
    await world.keep()
    const [request] = world.requests
    assert.equal(request?.get("hub.mode"), "subscribe")
    assert.equal(request?.get("hub.topic"), TOPIC)
    assert.equal(request?.get("hub.lease_seconds"), "864000")
    assert.match(
        request?.get("hub.callback") ?? "",
        /^https:\/\/app\.example\/api\/youtube-notices\/key\d$/,
    )
    for (const [query, url] of [
        [{}, "/youtube-notices/guess"],
        [{ "hub.topic": TOPIC.replace("UCQ", "UCR") }],
        [{ "hub.mode": "unsubscribe" }],
        [{ "hub.lease_seconds": "soon" }],
    ] as const)
        assert.equal((await world.question(query, url)).statusCode, 404)
    assert.equal(
        (await world.storage.noticeLeases.find(LINK))?.leaseUntil,
        undefined,
    )

    // Its answer may get lost, so the hub may ask twice.
    for (let time = 0; time < 2; time += 1) {
        const answer = await world.question()
        assert.equal(answer.statusCode, 200)
        assert.equal(answer.body, "<b>123</b>")
        assert.match(String(answer.headers["content-type"]), /^text\/plain/)
    }
    assert.deepEqual(
        (await world.storage.noticeLeases.find(LINK))?.leaseUntil,
        new Date(+START + 10 * DAY),
    )
    // Long after our request, nobody of ours asked for it.
    world.at(2 * HOUR)
    assert.equal((await world.question()).statusCode, 404)
})

test("only a signed Notice makes the channel due, and its check reads past the cache", async (t) => {
    const world = await followedChannel(t)
    await world.lease()
    const wrong = `sha1=${"0".repeat(40)}`
    for (const signature of ["none", wrong, "sha1=", "md5=00", "sha1"])
        assert.equal((await world.notice(signature)).statusCode, 204)
    assert.equal(await world.isDue(), false)
    assert.equal(
        (await world.storage.noticeLeases.find(LINK))?.noticedAt,
        undefined,
    )

    assert.equal((await world.notice()).statusCode, 204)
    assert.equal(await world.isDue(), true)
    world.videos.push("new")
    await world.check()
    assert.equal(world.fetched[0]?.pastCache, true)
    const stored = await world.storage.posts.storedIds(LINK, ["new"])
    assert.ok(stored.has("new"))
    // The daily check that follows takes whatever copy there is.
    assert.equal(await world.nextCheck(), 24 * 60)
    world.at(DAY)
    await world.check()
    assert.equal(world.fetched[1]?.pastCache, false)
})

test("Notices close together share one check", async (t) => {
    const world = await followedChannel(t)
    await world.lease()
    await world.notice()
    await world.notice()
    await world.check()
    world.at(MINUTE)
    await world.notice()
    world.at(2 * MINUTE)
    await world.notice()
    assert.equal(await world.isDue(), false)
    assert.equal(await world.nextCheck(), 5)
    world.at(5 * MINUTE)
    await world.check()
    assert.equal(world.fetched.length, 2)
    assert.equal(await world.nextCheck(), 24 * 60 + 5)
})

test("a Notice that comes during a check is not lost", async (t) => {
    const world = await followedChannel(t)
    await world.lease()
    world.during.check = () => {
        world.at(1000)
        return world.notice()
    }
    world.at(0)
    await world.storage.sources.bringForward([LINK], START)
    await world.check()
    assert.equal(await world.nextCheck(), 5)
})

test("a Notice leaves an unreachable channel, a failed one and a wait alone", async (t) => {
    const failed = { error: "Provider answered 500" }
    const unreachable = await followedChannel(t, {
        state: { ...failed, automaticFailures: 14 },
    })
    await unreachable.lease()
    await unreachable.notice()
    assert.equal(await unreachable.nextCheck(), undefined)

    const backingOff = await followedChannel(t, { state: failed })
    await backingOff.lease()
    await backingOff.notice()
    assert.equal(await backingOff.nextCheck(), 12 * 60)

    const waiting = await followedChannel(t)
    await waiting.lease()
    await waiting.storage.siteWaits.hold("youtube.com", new Date(+START + HOUR))
    await waiting.notice()
    assert.equal(await waiting.isDue(), false)
    waiting.at(HOUR)
    assert.equal(await waiting.isDue(), true)
})

test("a channel is polled once a day during its lease and as before after it", async (t) => {
    const world = await followedChannel(t, { state: { dueAt: +START } })
    await world.check()
    assert.equal(await world.nextCheck(), 15)
    await world.lease()
    world.at(15 * MINUTE)
    await world.check()
    // Past the daily reset, and not for a reader who opens the app either.
    assert.equal(await world.nextCheck(), 15 + 24 * 60)
    world.at(5 * HOUR)
    const { refresh } = await world.source()
    assert.equal(refresh.dueForReader(new Date(+START + 5 * HOUR)), false)

    // Not renewed: the last check comes with the lease's end.
    world.at(9.5 * DAY)
    await world.check()
    assert.equal(await world.nextCheck(), 10 * 24 * 60)
    world.at(10 * DAY)
    await world.check()
    assert.ok((await world.nextCheck())! <= 10 * 24 * 60 + 720)
    assert.equal((await world.source()).refresh.state.noticesUntil, undefined)
})

test("a lease is renewed before it ends", async (t) => {
    const world = await followedChannel(t)
    await world.lease()
    world.at(5.9 * DAY)
    await world.keep()
    assert.equal(world.requests.length, 1)
    world.at(8 * DAY)
    await world.keep()
    assert.equal(world.requests.length, 2)
    assert.equal(
        world.requests[1]?.get("hub.callback"),
        world.requests[0]?.get("hub.callback"),
    )
    assert.equal((await world.question()).statusCode, 200)
    assert.deepEqual(
        (await world.storage.noticeLeases.find(LINK))?.leaseUntil,
        new Date(+START + 18 * DAY),
    )
})

test("the last reader's leaving ends the lease, and then it is forgotten", async (t) => {
    const world = await followedChannel(t)
    await world.lease()
    await world.storage.subscriptions.delete("ada", LINK)
    world.at(MINUTE)
    await world.keep()
    assert.equal(world.requests[1]?.get("hub.mode"), "unsubscribe")
    // Notices still on their way change nothing.
    await world.notice()
    assert.equal(await world.nextCheck(), 12 * 60)
    assert.equal((await world.question()).statusCode, 200)
    world.at(2 * HOUR)
    await world.keep()
    assert.equal(world.requests.length, 2)
    assert.equal(await world.storage.noticeLeases.find(LINK), undefined)
})

test("a hub that is down is asked once a run and holds up nothing", async (t) => {
    for (const status of [0, 503]) {
        const world = await followedChannel(t, {
            state: { dueAt: +START },
            channels: 3,
        })
        world.hubState.status = status
        await world.keep()
        assert.equal(world.requests.length, 1)
        await world.check()
        assert.equal(await world.nextCheck(), 15)
        world.at(MINUTE)
        await world.keep()
        assert.equal(world.requests.length, 2)
        assert.notEqual(
            world.requests[0]?.get("hub.topic"),
            world.requests[1]?.get("hub.topic"),
        )
        world.hubState.status = 202
        world.at(2 * HOUR)
        await world.keep()
        assert.equal(world.requests.length, 5)
    }
})

test("while YouTube is switched off its channels are not asked for", async (t) => {
    const world = await followedChannel(t, {
        off: PlatformsOff.from("youtube"),
    })
    await world.keep()
    assert.equal(world.requests.length, 0)
})

test("a channel with a Notice goes before Sources that are overdue", async (t) => {
    const world = await followedChannel(t)
    await world.lease()
    const overdue = "https://blog.example/feed"
    await world.storage.sources.save(
        new Source({
            rssLink: overdue,
            lastFetchAt: START,
            refreshState: { dueAt: +START - HOUR / 2 },
        }),
    )
    await world.storage.subscriptions.create(
        new Subscription({ userId: "ada", rssLink: overdue }),
    )
    await world.notice()
    const due = await world.storage.sources.listDue(START, {
        limit: 9,
        perSite: 9,
    })
    assert.deepEqual(
        due.map(({ rssLink }) => rssLink),
        [LINK, overdue],
    )
})
