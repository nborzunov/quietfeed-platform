import assert from "node:assert/strict"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { testUser } from "../support/testUser.js"
import {
    hoursAfter,
    PAST,
    post,
    source,
    storageScenario,
} from "./storageScenario.js"

storageScenario(
    "a Source's publications: every Post counts, the newest dated one is the latest",
    async ({ open, id, link }) => {
        const [dated, undated] = [link("dated"), link("undated")]
        const { posts } = await open({
            sources: [source(dated), source(undated)],
            posts: [
                post(id("old"), dated, { publishedAt: PAST }),
                post(id("new"), dated, { publishedAt: hoursAfter(PAST, 5) }),
                post(id("unknown"), dated),
                post(id("only"), undated),
            ],
        })
        assert.deepEqual(
            await posts.publicationsByLinks([dated, undated, link("none")]),
            new Map([
                [dated, { count: 3, latestAt: hoursAfter(PAST, 5) }],
                [undated, { count: 1 }],
            ]),
        )
    },
)

storageScenario(
    "saving Posts returns those stored for the first time; an id listed twice keeps the last",
    async ({ open, id, link }) => {
        const [first, second] = [link("first"), link("second")]
        const { posts } = await open({
            sources: [source(first), source(second)],
            posts: [
                post(id("kept"), first, {
                    title: "Before",
                    imageUrl: "https://example.com/a.png",
                    discoveredAt: PAST,
                }),
            ],
        })
        const fresh = post(id("fresh"), first, { title: "Last" })
        assert.deepEqual(
            await posts.saveAll([
                post(id("fresh"), first, { title: "First" }),
                post(id("kept"), first, { title: "After" }),
                fresh,
            ]),
            [fresh],
        )
        const [kept] = await posts.listByIds([id("kept")])
        assert.deepEqual(
            [kept?.title, kept?.imageUrl, kept?.discoveredAt],
            ["After", "https://example.com/a.png", PAST],
        )
        assert.equal((await posts.listByIds([id("fresh")]))[0]?.title, "Last")
        // A Post another Source lists stays with its own.
        assert.deepEqual(
            await posts.saveAll([post(id("kept"), second, { title: "Moved" })]),
            [],
        )
        const [stayed] = await posts.listByIds([id("kept")])
        assert.deepEqual([stayed?.rssLink, stayed?.title], [first, "After"])
    },
)

storageScenario(
    "storage's own clock says when a Post was found; an older Post has no such time",
    async ({ open, id, link }) => {
        const rssLink = link("news")
        const { posts, userPosts } = await open({ sources: [source(rssLink)] })
        const before = await userPosts.currentTime()
        const claimed = { discoveredAt: PAST }
        await posts.saveAll([post(id("new"), rssLink, claimed)])
        const older = post(id("older"), rssLink, claimed)
        assert.deepEqual(await posts.addOlder([older]), [older])
        assert.deepEqual(await posts.addOlder([older]), [])

        const [found] = await posts.listByIds([id("new")])
        assert.ok(found!.discoveredAt! >= before)
        const [loaded] = await posts.listByIds([id("older")])
        assert.equal(loaded?.discoveredAt, undefined)
    },
)

storageScenario("a Post needs its Source", async ({ open, id, link }) => {
    const { posts } = await open()
    const orphan = post(id("orphan"), link("nowhere"))
    await assert.rejects(posts.saveAll([orphan]))
    await assert.rejects(posts.addOlder([orphan]))
    assert.deepEqual(await posts.listByIds([id("orphan")]), [])
})

storageScenario(
    "a Source's Posts read newest first, undated ones last",
    async ({ open, id, link }) => {
        const rssLink = link("news")
        const { posts } = await open({
            sources: [source(rssLink)],
            posts: [
                post(id("undated"), rssLink),
                post(id("old"), rssLink, { publishedAt: PAST }),
                post(id("new"), rssLink, { publishedAt: hoursAfter(PAST, 1) }),
            ],
        })
        assert.deepEqual(
            (await posts.listByLink(rssLink)).map((item) => item.id),
            [id("new"), id("old"), id("undated")],
        )
    },
)

storageScenario(
    "a Digest's Posts are those found while the reader was subscribed, newest find first",
    async ({ open, id, link }) => {
        const ada = id("ada")
        const [followed, left] = [link("followed"), link("left")]
        const found = (name: string, rssLink: string, hours: number) =>
            post(id(name), rssLink, { discoveredAt: hoursAfter(PAST, hours) })
        const { posts } = await open({
            users: [testUser(ada)],
            sources: [source(followed), source(left)],
            posts: [
                found("before", followed, 0),
                found("first", followed, 1),
                found("last", followed, 4),
                found("after-period", followed, 5),
                post(id("older"), followed),
                found("while-left", left, 2),
                found("once-left", left, 3),
            ],
            subscriptions: [
                new Subscription({
                    userId: ada,
                    rssLink: followed,
                    subscribedAt: hoursAfter(PAST, 1),
                }),
                new Subscription({
                    userId: ada,
                    rssLink: left,
                    subscribedAt: PAST,
                    removedAt: hoursAfter(PAST, 3),
                }),
            ],
        })
        const listed = await posts.listDiscoveredWhileSubscribed(ada, {
            start: PAST,
            end: hoursAfter(PAST, 5),
        })
        const row = (name: string, rssLink: string) => ({
            id: id(name),
            rssLink,
            title: `Title ${id(name)}`,
        })
        assert.deepEqual(listed, [
            row("last", followed),
            row("while-left", left),
            row("first", followed),
        ])
    },
)

storageScenario(
    "a Source loads its older Posts once; saving progress never starts a load",
    async ({ open, link }) => {
        const [loading, idle] = [link("loading"), link("idle")]
        const { sourceHistories } = await open({
            sources: [source(loading), source(idle)],
        })
        const load = SourceHistory.start(loading, PAST)
        assert.equal(await sourceHistories.start(load), true)
        assert.equal(await sourceHistories.start(load), false)
        await assert.rejects(
            sourceHistories.start(SourceHistory.start(link("nowhere"), PAST)),
        )

        await sourceHistories.save(load.fail("quota", hoursAfter(PAST, 1)))
        await sourceHistories.save(SourceHistory.start(idle, PAST))
        assert.deepEqual(
            await sourceHistories.statesByLinks([loading, idle]),
            new Map([[loading, "failed"]]),
        )
    },
)

storageScenario(
    "a load's checkpoint is stored with its progress, and cleared with it",
    async ({ open, id, link }) => {
        const rssLink = link("loading")
        const { sourceHistories } = await open({ sources: [source(rssLink)] })
        const load = SourceHistory.start(rssLink, PAST)
        await sourceHistories.start(load)
        assert.deepEqual(await sourceHistories.find(rssLink), load)

        const { history } = load.takePage([post(id("a"), rssLink)], "c1", PAST)
        assert.equal(history.checkpoint?.pages, 1)
        await sourceHistories.save(history)
        assert.deepEqual(await sourceHistories.find(rssLink), history)

        const restarted = history.failFromStart("cursor unreadable", PAST)
        await sourceHistories.save(restarted)
        assert.deepEqual(await sourceHistories.find(rssLink), restarted)
    },
)

storageScenario(
    "existing Posts are told from ones that are gone, whatever their Source",
    async ({ open, id, link }) => {
        const [first, second] = [link("first"), link("second")]
        const { posts } = await open({
            sources: [source(first), source(second)],
            posts: [post(id("a"), first), post(id("b"), second)],
        })
        assert.deepEqual(
            await posts.existingIds([id("a"), id("b"), id("gone")]),
            new Set([id("a"), id("b")]),
        )
        assert.deepEqual(await posts.existingIds([]), new Set())
    },
)

storageScenario(
    "a stored Post gains its audio and length, and keeps them when a later answer has none",
    async ({ open, id, link }) => {
        const show = link("show")
        const { posts } = await open({
            sources: [source(show)],
            posts: [post(id("episode"), show)],
        })
        const facts = {
            audioUrl: "https://audio.example/1.mp3",
            lengthSeconds: 3723,
        }
        const stored = async (name: string) => {
            const [found] = await posts.listByIds([id(name)])
            return [found?.audioUrl, found?.lengthSeconds]
        }
        assert.deepEqual(
            await posts.saveAll([post(id("episode"), show, facts)]),
            [],
            "it is not new",
        )
        await posts.saveAll([post(id("episode"), show, { title: "Later" })])
        assert.deepEqual(await stored("episode"), Object.values(facts))
        await posts.addOlder([post(id("older"), show, facts)])
        assert.deepEqual(await stored("older"), Object.values(facts))
    },
)

storageScenario(
    "lengths are asked for, told once and forgotten within one Source",
    async ({ open, id, link }) => {
        const [channel, other] = [link("channel"), link("other")]
        const [a, b, c] = [id("a"), id("b"), id("c")]
        const { posts } = await open({
            sources: [source(channel), source(other)],
            posts: [post(a, channel), post(b, channel), post(c, other)],
        })
        const lengths = async () => {
            const found = await posts.listByIds([a, b, c])
            const byId = new Map(found.map((row) => [row.id, row]))
            return [a, b, c].map((name) => byId.get(name)?.lengthSeconds)
        }
        assert.deepEqual(
            (await posts.lengthUnknown(channel, [a, b, c])).toSorted(),
            [a, b].toSorted(),
        )
        await posts.recordLengths(new Map())
        await posts.recordLengths(
            new Map([
                [a, 60],
                [c, 90],
            ]),
        )
        await posts.recordLengths(new Map([[a, 61]]))
        assert.deepEqual(await lengths(), [60, undefined, 90])
        assert.deepEqual(await posts.lengthUnknown(channel, [a, b]), [b])
        await posts.forgetLengths(channel)
        assert.deepEqual(await lengths(), [undefined, undefined, 90])
    },
)

storageScenario(
    "a Post's full article: one claim at a time, tried again an hour after a failure, kept by later saves",
    async ({ open, id, link }) => {
        const rssLink = link("news")
        const [a, b] = [id("a"), id("b")]
        const { posts } = await open({
            sources: [source(rssLink)],
            posts: [post(a, rssLink), post(b, rssLink)],
        })
        const claims = await Promise.all(
            [1, 2, 3].map(() => posts.claimArticle(a, PAST)),
        )
        assert.deepEqual(
            claims.toSorted((x) => (x.claimed ? -1 : 1)),
            [
                { claimed: true, tries: 1 },
                { claimed: false, state: "loading" },
                { claimed: false, state: "loading" },
            ],
        )
        // Lost with its server: another opening takes over.
        const later = hoursAfter(PAST, 1)
        assert.deepEqual(await posts.claimArticle(a, later), {
            claimed: true,
            tries: 2,
        })
        await posts.endArticle(a, { state: "failed" })
        assert.deepEqual(await posts.claimArticle(a, later), {
            claimed: false,
            state: "failed",
        })
        assert.deepEqual(await posts.claimArticle(a, hoursAfter(PAST, 2)), {
            claimed: true,
            tries: 3,
        })
        await posts.endArticle(a, { state: "ready", content: "Whole" })
        await posts.saveAll([
            post(a, rssLink, { title: "New", content: "Start" }),
            post(b, rssLink, { content: "Start" }),
        ])
        const stored = await posts.listByIds([a, b])
        const byId = new Map(stored.map((found) => [found.id, found]))
        assert.partialDeepStrictEqual(byId.get(a), {
            title: "New",
            content: "Whole",
            article: "ready",
        })
        assert.equal(byId.get(b)?.content, "Start")

        await posts.claimArticle(b, PAST)
        await posts.claimArticle(b, hoursAfter(PAST, 1))
        await posts.claimArticle(b, hoursAfter(PAST, 2))
        // Lost with its last try.
        assert.deepEqual(await posts.claimArticle(b, hoursAfter(PAST, 3)), {
            claimed: false,
            state: "failed",
        })
    },
)
