import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { listSubscriptionOutline } from "../application/accounts/exportAccount.js"
import type { RunImportDeps } from "../application/imports/runImport.js"
import { storedSourceLinks } from "../application/sources/storedSourceLinks.js"
import type { EventPayloads } from "../domain/events/payloads.js"
import { opmlSubscriptions } from "../domain/imports/opmlSubscriptions.js"
import { RefreshesBusy } from "../domain/sources/refreshPolicy.js"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { TopicTree } from "../domain/topics/topicTree.js"
import {
    bullmqImportQueue,
    registerImportJobs,
} from "../infrastructure/imports/importJobs.js"
import { readImportFile } from "../infrastructure/imports/readImportFile.js"
import { readOpml } from "../infrastructure/imports/readOpml.js"
import { RssFeedFetcher } from "../infrastructure/rss/rssFeedFetcher.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { featuresOff } from "../test/support/featuresOff.js"
import { siteSources, type Answer } from "../test/support/siteReplay.js"
import {
    quietLog,
    testQueues,
    withOutages,
} from "../test/support/testQueues.js"
import { testStorage, type StoredState } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { domainFailure } from "./errors.js"
import { importRoutes } from "./imports.js"
import { subscriptionsOpml } from "./opml.js"

const ada = testUser("ada")
const link = (name: string) => `https://${name}.example/feed`
const feed = (title: string) =>
    `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title>
    <item><guid>${title}-1</guid><title>Hello</title><link>https://x.example/${title}</link></item>
    </channel></rss>`
const file = (body: string) =>
    `<?xml version="1.0"?><opml version="1.0"><head/><body>${body}</body></opml>`
const outline = (name: string, inner = "") =>
    inner
        ? `<outline text="${name}">${inner}</outline>`
        : `<outline type="rss" text="${name}" xmlUrl="${link(name)}"/>`

/** A reader importing files while sites answer with `answers`, by address. */
async function world(
    t: TestContext,
    {
        answers = {},
        state = {},
        limits = {},
        feedsPerTurn,
        busyRetryMs = 0,
    }: {
        answers?: Record<string, Answer>
        state?: StoredState
        limits?: Partial<{ maxBytes: number; maxFeeds: number }>
        feedsPerTurn?: number
        busyRetryMs?: number
    } = {},
) {
    const site = siteSources((address) => answers[address.href])
    const reader = new RssFeedFetcher(site)
    const store = await testStorage({ users: [ada], ...state })
    const queues = await testQueues()
    const { queue, redis } = withOutages(bullmqImportQueue(queues.jobs))
    const progress: EventPayloads["import.progress"][] = []
    const turns: string[] = []
    const deps = {
        ...featuresOff,
        ...store,
        siteWaits: store.siteWaits,
        now: () => new Date(),
        feeds: reader,
        feedPages: reader,
        sourceLinks: reader,
        followedLinks: storedSourceLinks(store.sources, reader),
        readImportFile,
        importLimits: { maxBytes: 100_000, maxFeeds: 50, ...limits },
        importQueue: queue,
        takeTurn: async (address: string) => void turns.push(address),
        errorCode: (error: unknown) => domainFailure(error)?.body.error,
        events: {
            async publish(name: string, payload: unknown) {
                if (name === "import.progress")
                    progress.push(payload as EventPayloads["import.progress"])
            },
        },
    } satisfies RunImportDeps & Record<string, unknown>
    const app = await createRouteTestApp(
        t,
        importRoutes({ deps, sessionUserId: async (token) => token }),
    )
    const send = async (
        method: "GET" | "POST",
        url: string,
        opml?: string,
        user = "ada",
    ) => {
        const response = await app.inject({
            method,
            url,
            headers: { cookie: `session=${user}` },
            ...(opml === undefined ? {} : { payload: { file: opml } }),
        })
        return { status: response.statusCode, body: response.json() }
    }
    return {
        answers,
        store,
        site,
        queues,
        redis,
        progress,
        turns,
        preview: (opml: string) => send("POST", "/import/preview", opml),
        start: (opml: string) => send("POST", "/import", opml),
        retry: () => send("POST", "/import/retry"),
        run: async (user?: string) =>
            (await send("GET", "/import", undefined, user)).body.run,
        work: () =>
            queues.work((jobs) =>
                registerImportJobs(jobs, deps, {
                    log: quietLog,
                    feedsPerTurn,
                    busyRetryMs,
                }),
            ),
        opml: async () =>
            subscriptionsOpml(
                await listSubscriptionOutline(ada, store),
                new Date(0),
            ),
    }
}

/** Link to outcome, or to the code of the failure. */
const outcomes = (run: {
    entries: { link: string; outcome?: string; error?: string }[]
}) =>
    Object.fromEntries(
        run.entries.map(({ link, outcome, error }) => [link, error ?? outcome]),
    )

test("a file is summed up first; confirming it follows its feeds, with groups as Topics", async (t) => {
    const { preview, start, run, work, store, progress } = await world(t, {
        answers: {
            [link("news")]: feed("News"),
            [link("rust")]: feed("Rust"),
            [link("loose")]: feed("Loose"),
        },
        state: {
            topicTrees: [
                new TopicTree({
                    userId: "ada",
                    topics: [
                        {
                            id: "tech",
                            parentId: null,
                            name: "Tech",
                            position: 0,
                        },
                    ],
                    subscriptions: [],
                }),
            ],
        },
    })
    const opml = file(
        outline("tech", outline("news") + outline("Code", outline("rust"))) +
            outline("loose"),
    )
    assert.deepEqual((await preview(opml)).body, {
        ok: true,
        feeds: 3,
        groups: 2,
        alreadySubscribed: 0,
    })
    assert.equal(await run(), null)
    assert.equal((await store.topics.load("ada")).topics.length, 1)

    const started = await start(opml)
    assert.equal(started.status, 200)
    assert.deepEqual([started.body.run.total, started.body.run.done], [3, 0])
    await work()

    const finished = await run()
    assert.ok(finished.finishedAt)
    assert.deepEqual(
        [finished.subscribed, finished.alreadySubscribed, finished.failed],
        [3, 0, 0],
    )
    const tree = await store.topics.load("ada")
    const code = tree.topics.find(({ name }) => name === "Code")!
    assert.equal(tree.topics.length, 2, "Tech is filled, not added again")
    assert.equal(code.parentId, "tech")
    assert.deepEqual(
        Object.fromEntries(
            tree.subscriptions.map(({ rssLink, topicId }) => [
                rssLink,
                topicId,
            ]),
        ),
        {
            [link("news")]: "tech",
            [link("rust")]: code.id,
            [link("loose")]: null,
        },
    )
    const subscription = await store.subscriptions.find("ada", link("news"))
    assert.equal(subscription?.notify, false)
    const unread = await store.db.query.userPosts.findMany()
    assert.deepEqual(unread, [], "existing Posts start read")

    const last = progress.at(-1)!
    assert.deepEqual(
        [last.userId, last.state, last.done, last.subscribed],
        ["ada", "finished", 3, 3],
    )
    assert.equal(await run("grace"), null)
})

test("each feed gets its own outcome, and only failed ones are tried again", async (t) => {
    const { start, retry, run, work, answers, site, store } = await world(t, {
        answers: {
            [link("good")]: feed("Good"),
            [link("down")]: { status: 503 },
            "https://many.example/": `<html><head>
                <link rel="alternate" type="application/rss+xml" href="/a">
                <link rel="alternate" type="application/rss+xml" href="/b"></head></html>`,
            "https://plain.example/": "<html><body>Hi</body></html>",
        },
    })
    await start(
        file(
            outline("down") +
                outline("good") +
                '<outline text="Many" xmlUrl="https://many.example"/>' +
                '<outline text="Plain" xmlUrl="https://plain.example"/>' +
                '<outline text="Bad" xmlUrl="file:///etc/passwd"/>' +
                '<outline text="Inside" xmlUrl="http://127.0.0.1/feed"/>',
        ),
    )
    await work()
    assert.deepEqual(outcomes(await run()), {
        [link("down")]: "source-unavailable",
        [link("good")]: "subscribed",
        "https://many.example": "several-feeds",
        "https://plain.example": "no-feed-found",
        "file:///etc/passwd": "invalid-link",
        "http://127.0.0.1/feed": "invalid-link",
    })

    // Its site is back, and the wait after a failed check is over.
    answers[link("down")] = feed("Down")
    await store.db.execute(
        `update sources set refresh_state = null where rss_link = '${link("down")}'`,
    )
    const before = site.calls.filter((url) => url === link("good")).length
    const again = await retry()
    assert.equal(again.status, 200)
    assert.equal(again.body.run.finishedAt, undefined)
    assert.deepEqual([again.body.run.done, again.body.run.failed], [1, 0])
    await work()
    const finished = await run()
    assert.equal(outcomes(finished)[link("down")], "subscribed")
    assert.deepEqual([finished.subscribed, finished.failed], [2, 4])
    assert.equal(
        site.calls.filter((url) => url === link("good")).length,
        before,
        "a followed feed is not asked again",
    )
})

test("Sources already followed stay as they are, and importing twice adds nothing", async (t) => {
    const state: StoredState = {
        sources: ["kept", "left"].map(
            (name) =>
                new Source({ rssLink: link(name), lastFetchAt: new Date() }),
        ),
        subscriptions: [
            new Subscription({
                userId: "ada",
                rssLink: link("kept"),
                notify: true,
            }),
            new Subscription({
                userId: "ada",
                rssLink: link("left"),
                notify: true,
                removedAt: new Date(),
            }),
        ],
    }
    const { preview, start, run, work, store, turns } = await world(t, {
        state,
    })
    const opml = file(outline("Group", outline("kept") + outline("left")))
    assert.equal((await preview(opml)).body.alreadySubscribed, 1)
    await start(opml)
    await work()
    assert.deepEqual(outcomes(await run()), {
        [link("kept")]: "alreadySubscribed",
        [link("left")]: "subscribed",
    })
    const place = async (name: string) =>
        (await store.topics.load("ada")).subscriptions.find(
            ({ rssLink }) => rssLink === link(name),
        )?.topicId
    const [group] = (await store.topics.load("ada")).topics
    assert.equal(await place("kept"), null)
    assert.equal(await place("left"), group!.id)
    const notify = async (name: string) =>
        (await store.subscriptions.find("ada", link(name)))?.notify
    assert.equal(await notify("kept"), true)
    assert.equal(await notify("left"), false, "an import never notifies")
    assert.deepEqual(turns, [link("left")], "a followed feed waits for no turn")

    await start(opml)
    await work()
    assert.equal((await run()).alreadySubscribed, 2)
    assert.equal((await store.topics.load("ada")).topics.length, 1)
})

test("our own export imports back whole: every Topic, empty ones too, in order", async (t) => {
    const channel =
        "https://www.youtube.com/feeds/videos.xml?channel_id=UCQXaIyeRqHjK9EK41b8J3yQ"
    const answers = {
        [link("a")]: feed("A &amp; B"),
        [link("b")]: feed("B"),
        [channel]:
            '<feed xmlns="http://www.w3.org/2005/Atom"><title>Brett</title></feed>',
    }
    const first = await world(t, { answers })
    await first.start(
        file(
            outline(
                "News &amp; more",
                outline("b") +
                    '<outline text="Empty"/>' +
                    `<outline text="Brett" xmlUrl="${channel}"/>`,
            ) + outline("a"),
        ),
    )
    await first.work()
    const exported = await first.opml()
    assert.match(exported, /Empty/)

    const second = await world(t, { answers })
    await second.start(exported)
    await second.work()
    assert.equal((await second.run()).subscribed, 3)
    assert.equal(await second.opml(), exported)
})

test("an export that names Sources without a feed is followed by their Source links", async (t) => {
    const { preview } = await world(t)
    const mc = 'xmlns:mc="urn:media-crawler:opml"'
    const body = `<outline type="rss" text="Ada" xmlUrl="https://x.example/rss" mc:sourceLink="https://x.example/ada"/>
        <outline type="link" text="News" url="https://t.example/news"/>`
    const own = `<opml version="2.0" ${mc}><body>${body}</body></opml>`
    assert.equal((await preview(own)).body.feeds, 2)
    // In any other file a plain link is a bookmark.
    const { outlines } = readOpml(own)
    assert.equal(
        outlines[0]!.attributes["mc:sourcelink"],
        "https://x.example/ada",
    )
    assert.equal((await preview(file(body))).body.feeds, 1)
})

test("a file that can't be imported says why, and nothing is stored", async (t) => {
    const { preview, start, run } = await world(t, {
        limits: { maxFeeds: 2, maxBytes: 500 },
    })
    const cases: [string, number, string][] = [
        ["not xml at all", 400, "invalid-import-file"],
        ["<html><body><p>Hi</p></body></html>", 400, "invalid-import-file"],
        ["<opml version='2.0'><head/></opml>", 400, "invalid-import-file"],
        [file(""), 400, "import-empty"],
        [file('<outline text="Empty"/>'), 400, "import-empty"],
        [
            file(["a", "b", "c"].map((name) => outline(name)).join("")),
            400,
            "import-too-many-feeds",
        ],
        [file(outline("a") + " ".repeat(500)), 413, "import-too-large"],
        [file(" ".repeat(5_000)), 413, "import-too-large"],
    ]
    for (const [opml, status, error] of cases)
        for (const send of [preview, start])
            assert.deepEqual(await send(opml), { status, body: { error } })
    assert.equal(await run(), null)
})

/** Google Takeout's `subscriptions.csv`, with a header in the reader's language. */
const takeout = (...rows: string[]) =>
    ["\uFEFFID канала,URL канала,Название канала", ...rows, ""].join("\r\n")
const youtube = (letter: string) => {
    const id = `UC${letter.repeat(22)}`
    return {
        id,
        page: `http://www.youtube.com/channel/${id}`,
        feed: `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`,
    }
}

test("a Takeout list of YouTube channels follows them all, outside any Topic", async (t) => {
    const [a, b, c] = ["a", "b", "c"].map(youtube) as [
        ReturnType<typeof youtube>,
        ReturnType<typeof youtube>,
        ReturnType<typeof youtube>,
    ]
    const { preview, start, run, work, store } = await world(t, {
        answers: Object.fromEntries(
            [a, b, c].map((channel) => [channel.feed, feed(channel.id)]),
        ),
    })
    const csv = takeout(
        `${a.id},${a.page},"Bread, butter and ""jam"""`,
        `${b.id},${b.page},"Two`,
        `lines"`,
        `${c.id},${c.page},`,
        `${a.id},${a.page},Again`,
    )
    assert.deepEqual((await preview(csv)).body, {
        ok: true,
        feeds: 3,
        groups: 0,
        alreadySubscribed: 0,
    })
    assert.equal((await start(csv)).status, 200)
    await work()
    const finished = await run()
    assert.deepEqual(
        finished.entries.map(
            ({ link, title, outcome }: Record<string, string>) => [
                link,
                title,
                outcome,
            ],
        ),
        [
            [a.feed, 'Bread, butter and "jam"', "subscribed"],
            [b.feed, "Two lines", "subscribed"],
            [c.feed, undefined, "subscribed"],
        ],
    )
    const tree = await store.topics.load("ada")
    assert.deepEqual(tree.topics, [])

    assert.equal((await preview(csv)).body.alreadySubscribed, 3)
    await start(csv)
    await work()
    assert.equal((await run()).alreadySubscribed, 3)
})

test("a CSV that isn't a list of channels, or holds too many, writes nothing", async (t) => {
    const { preview, start, run, store } = await world(t, {
        limits: { maxFeeds: 1, maxBytes: 500 },
    })
    const row = (letter: string) =>
        `${youtube(letter).id},${youtube(letter).page},Name`
    const files: [string, number, string][] = [
        ["Name,Amount\r\nBread,2\r\n", 400, "invalid-import-file"],
        [takeout(), 400, "invalid-import-file"],
        [`Id,Url,Name\n${youtube("a").id},,`, 400, "invalid-import-file"],
        [
            // The channel and its address must be the same one.
            takeout(`${youtube("a").id},${youtube("b").page},Name`),
            400,
            "invalid-import-file",
        ],
        [takeout(row("a"), row("b")), 400, "import-too-many-feeds"],
        [takeout(row("a")) + "x".repeat(500), 413, "import-too-large"],
    ]
    for (const [text, status, error] of files)
        for (const send of [preview, start]) {
            const answer = await send(text)
            assert.deepEqual(
                [answer.status, answer.body.error],
                [status, error],
            )
        }
    assert.equal(await run(), null)
    assert.deepEqual((await store.topics.load("ada")).subscriptions, [])
})

test("a member's own feed address is refused with a reason, and its secret is never stored", async (t) => {
    const personal = (name: string) =>
        `https://www.patreon.com/rss/${name}?auth=made-up-token`
    const stored = personal("stored")
    const { start, retry, run, work, store, site } = await world(t, {
        answers: { [link("good")]: feed("Good") },
        // Followed by someone else before such addresses were refused.
        state: {
            sources: [new Source({ rssLink: stored, lastFetchAt: new Date() })],
        },
    })
    const entry = (address: string) =>
        `<outline type="rss" text="Show" xmlUrl="${address}"/>`
    const opml = file(entry(stored) + entry(personal("a")) + outline("good"))
    await start(opml)
    await work()
    const failures = async () =>
        (await run()).entries.map((e: { error?: string }) => e.error)
    assert.deepEqual(await failures(), [
        "personal-feed",
        "personal-feed",
        undefined,
    ])
    await retry()
    await work()
    assert.equal((await failures())[0], "personal-feed")
    assert.doesNotMatch(JSON.stringify(await run()), /made-up-token/)
    assert.equal(await store.sources.findByLink(personal("a")), null)
    assert.ok(!site.calls.some((url) => url.includes("patreon")))
    assert.equal((await store.topics.load("ada")).subscriptions.length, 1)
})

test("one import at a time: another, or a retry, waits until it finished", async (t) => {
    const { start, retry, work } = await world(t, {
        answers: { [link("a")]: feed("A") },
    })
    assert.equal((await retry()).status, 404)
    const [one, two] = await Promise.all([
        start(file(outline("a"))),
        start(file(outline("a"))),
    ])
    assert.deepEqual([one.status, two.status].toSorted(), [200, 409])
    assert.deepEqual(await retry(), {
        status: 409,
        body: { error: "import-running" },
    })
    await work()
    assert.equal((await start(file(outline("a")))).status, 200)
})

test("a long import takes turns, and one that Redis lost goes on later", async (t) => {
    const names = ["a", "b", "c", "d", "e"]
    const { start, run, work, redis, queues } = await world(t, {
        answers: Object.fromEntries(
            names.map((name) => [link(name), feed(name)]),
        ),
        feedsPerTurn: 2,
    })
    redis.down = true
    const { status } = await start(
        file(names.map((name) => outline(name)).join("")),
    )
    assert.equal(status, 200)
    redis.down = false
    await work()
    assert.equal((await run()).done, 0)
    await queues.jobs.enqueue("import.reconcile", {})
    await work()
    const finished = await run()
    assert.equal(finished.subscribed, 5)
    assert.ok(finished.finishedAt)
})

test("a site that asked us to wait is not asked again by the import", async (t) => {
    const { start, run, work, site } = await world(t, {
        answers: {
            "https://busy.example/1": {
                status: 429,
                headers: { "retry-after": "3600" },
            },
            "https://busy.example/2": feed("Two"),
        },
    })
    await start(
        file(
            ["1", "2"]
                .map(
                    (n) =>
                        `<outline text="${n}" xmlUrl="https://busy.example/${n}"/>`,
                )
                .join(""),
        ),
    )
    await work()
    assert.equal((await run()).failed, 2)
    assert.ok(!site.calls.includes("https://busy.example/2"))
})

test("a file with the feed addresses of followed accounts follows none a second time", async (t) => {
    const creator = "https://vimeo.com/user123"
    const now = new Date()
    const { preview, start, work, run, site, store } = await world(t, {
        state: {
            sources: [new Source({ rssLink: creator, lastFetchAt: now })],
            subscriptions: [
                new Subscription({
                    userId: "ada",
                    rssLink: creator,
                    subscribedAt: now,
                }),
            ],
        },
    })
    // As our export wrote it before it named the Source link.
    const old = file(
        `<outline type="rss" text="Ada" xmlUrl="${creator}/videos/rss"/>`,
    )
    assert.equal((await preview(old)).body.alreadySubscribed, 1)
    await start(old)
    await work()
    assert.equal((await run()).alreadySubscribed, 1)
    assert.deepEqual(site.calls, [])
    assert.equal((await store.subscriptions.listByUser("ada")).length, 1)
})

test("accounts whose feed has another address keep their Source links through an export", async (t) => {
    const links = [
        "https://mastodon.example/api/v1/accounts/42",
        "https://api.soundcloud.com/users/42",
        "https://vimeo.com/user123",
    ]
    const now = new Date()
    const { opml } = await world(t, {
        state: {
            sources: links.map(
                (rssLink) => new Source({ rssLink, lastFetchAt: now }),
            ),
            subscriptions: links.map(
                (rssLink) =>
                    new Subscription({
                        userId: "ada",
                        rssLink,
                        subscribedAt: now,
                    }),
            ),
        },
    })
    const { outlines, ownExport } = readOpml(await opml())
    const { feeds } = opmlSubscriptions(outlines, { maxFeeds: 9, ownExport })
    assert.deepEqual(
        feeds.map((entry) => entry.link).toSorted(),
        links.toSorted(),
    )
})

test("a site that asks for a wait while its feed is looked for is left alone too", async (t) => {
    const homepage = "<!doctype html><html></html>"
    const { start, run, work, site } = await world(t, {
        answers: {
            "https://busy.example/one": homepage,
            "https://busy.example/two": homepage,
            "https://busy.example/feed": {
                status: 429,
                headers: { "retry-after": "3600" },
            },
        },
    })
    await start(
        file(
            ["one", "two"]
                .map(
                    (page) =>
                        `<outline text="${page}" xmlUrl="https://busy.example/${page}"/>`,
                )
                .join(""),
        ),
    )
    await work()
    assert.equal((await run()).failed, 2)
    assert.deepEqual(site.calls, [
        "https://busy.example/one",
        "https://busy.example/feed",
    ])
})

test("a feed that got no turn to refresh waits for the import's next one", async (t) => {
    const { start, run, work, store } = await world(t, {
        answers: { [link("a")]: feed("A") },
    })
    const refresh = store.sources.serializeRefresh.bind(store.sources)
    let busy = 1
    store.sources.serializeRefresh = async (...args) => {
        if (busy-- > 0) throw new RefreshesBusy()
        return refresh(...args)
    }
    await start(file(outline("a")))
    await work()
    assert.deepEqual(outcomes(await run()), { [link("a")]: "subscribed" })
})

test("a feed that never gets a turn is asked for a few times, apart, then reported", async (t) => {
    const { start, run, work, store, site } = await world(t, {
        answers: { [link("a")]: feed("A"), [link("b")]: feed("B") },
        busyRetryMs: 150,
    })
    const refresh = store.sources.serializeRefresh.bind(store.sources)
    const refusedAt: number[] = []
    store.sources.serializeRefresh = async (rssLink, ...rest) => {
        if (rssLink !== link("a")) return refresh(rssLink, ...rest)
        // Fails the test instead of never ending it.
        if (refusedAt.length >= 20) throw new Error("asked without end")
        refusedAt.push(performance.now())
        throw new RefreshesBusy()
    }
    await start(file(outline("a") + outline("b")))
    await work()
    assert.deepEqual(outcomes(await run()), {
        [link("a")]: "unavailable",
        [link("b")]: "subscribed",
    })
    assert.equal(refusedAt.length, 5)
    assert.equal(site.calls.filter((call) => call === link("a")).length, 5)
    for (const [index, at] of refusedAt.slice(1).entries())
        assert.ok(at - refusedAt[index]! >= 140, "asked again at once")
})

test("a wait a site asks for is kept, though its feed got no turn to refresh", async (t) => {
    const busy = "https://busy.example/feed"
    const { start, run, work, store, site } = await world(t, {
        answers: {
            [busy]: { status: 429, headers: { "retry-after": "3600" } },
        },
    })
    store.sources.serializeRefresh = async () => {
        throw new RefreshesBusy()
    }
    await start(file(`<outline text="Busy" xmlUrl="${busy}"/>`))
    await work()
    assert.deepEqual(outcomes(await run()), { [busy]: "source-unavailable" })
    assert.deepEqual(site.calls, [busy])
})

test("an import that waits for a refresh turn first says how far it got", async (t) => {
    const names = ["a", "b", "c"]
    const now = new Date()
    const { start, work, store, progress } = await world(t, {
        answers: { [link("d")]: feed("D") },
        state: {
            sources: names.map(
                (name) => new Source({ rssLink: link(name), lastFetchAt: now }),
            ),
            subscriptions: names.map(
                (name) =>
                    new Subscription({
                        userId: "ada",
                        rssLink: link(name),
                        subscribedAt: now,
                    }),
            ),
        },
    })
    const refresh = store.sources.serializeRefresh.bind(store.sources)
    let told: number | undefined
    let tries = 0
    store.sources.serializeRefresh = async (...args) => {
        if (++tries === 1) throw new RefreshesBusy()
        told = progress.at(-1)?.done
        return refresh(...args)
    }
    await start(file([...names, "d"].map((name) => outline(name)).join("")))
    await work()
    assert.equal(told, 3)
})
