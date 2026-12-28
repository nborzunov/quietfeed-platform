import assert from "node:assert/strict"
import {
    listPosts,
    markPostsUnread,
} from "../../application/posts/postLists.js"
import {
    createMuteRule,
    deleteMuteRule,
    editMuteRule,
    listMuteRules,
    setHideShorts,
    unmutePost,
} from "../../application/muting/muteRules.js"
import { readDigest } from "../../application/digests/readDigests.js"
import { refreshSource } from "../../application/sources/refreshSource.js"
import type { ShortsCheck } from "../../application/sources/tellShorts.js"
import { toggleCollection } from "../../application/userPosts/toggleCollection.js"
import { toggleUserPostRead } from "../../application/userPosts/toggleUserPostRead.js"
import { Digest } from "../../domain/digests/digest.js"
import {
    MissingMuteRule,
    type MuteScope,
} from "../../domain/muting/muteRule.js"
import type { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { ShortsNotSupported } from "../../domain/sources/youtubeVideo.js"
import {
    NotSubscribed,
    Subscription,
} from "../../domain/subscriptions/subscription.js"
import { TopicNotFound, TopicTree } from "../../domain/topics/topicTree.js"
import type { UserPost } from "../../domain/userPosts/userPost.js"
import { featuresOff } from "../support/featuresOff.js"
import { fetchedItems } from "../support/fetchedItems.js"
import { testUser } from "../support/testUser.js"
import {
    hoursAfter,
    PAST,
    post,
    storageScenario,
    type Scenario,
} from "./storageScenario.js"

/*
 * Muting: Mute rules and Hide Shorts decide each reader's state when a crawl
 * finds a Post, and everything a reader sees follows from it.
 */

const CHANNEL =
    "https://www.youtube.com/feeds/videos.xml?channel_id=UC0123456789012345678901"
const hour = (hours: number) => hoursAfter(PAST, hours)
const watch = (id: string) => `https://www.youtube.com/watch?v=${id}`
const shorts = (id: string) => `https://www.youtube.com/shorts/${id}`

/** Ada and Grace follow a blog and a channel; Ada keeps the blog in Work > Deep. */
async function world({ open, id, link }: Scenario) {
    const [ada, grace] = [id("ada"), id("grace")]
    const blog = link("blog")
    const [work, deep] = [id("work"), id("deep")]
    const storage = await open({
        users: [testUser(ada), testUser(grace)],
        sources: [
            new Source({ rssLink: blog, title: "Blog", lastFetchAt: PAST }),
            new Source({
                rssLink: CHANNEL,
                title: "Channel",
                kind: "video",
                lastFetchAt: PAST,
            }),
        ],
        subscriptions: [ada, grace].flatMap((userId) =>
            [blog, CHANNEL].map(
                (rssLink) =>
                    new Subscription({ userId, rssLink, subscribedAt: PAST }),
            ),
        ),
        topicTrees: [
            new TopicTree({
                userId: ada,
                topics: [
                    { id: work, parentId: null, name: "Work", position: 0 },
                    { id: deep, parentId: work, name: "Deep", position: 0 },
                ],
                subscriptions: [
                    { rssLink: blog, topicId: deep, position: 0 },
                    { rssLink: CHANNEL, topicId: null, position: 0 },
                ],
            }),
        ],
    })
    let clock = hour(1)
    const events: { name: string; payload: unknown }[] = []
    const announced: UserPost[] = []
    const deps = {
        ...featuresOff,
        ...storage,
        now: () => clock,
        events: {
            async publish(name: string, payload: unknown) {
                events.push({ name, payload })
            },
        },
    }
    const crawl = (
        rssLink: string,
        posts: Post[],
        hours: number,
        check: ShortsCheck = featuresOff.shorts,
    ) => {
        clock = hour(hours)
        return refreshSource(
            rssLink,
            {
                ...deps,
                shorts: check,
                feeds: {
                    fetch: async () => ({
                        title: rssLink === blog ? "Blog" : "Channel",
                        kind: rssLink === blog ? "posts" : "video",
                        fetchedAt: clock,
                        items: fetchedItems(posts),
                    }),
                },
                newPosts: {
                    async record(created: readonly UserPost[]) {
                        announced.push(...created)
                        return { discovered: [], records: [] }
                    },
                    async announce() {},
                },
            },
            "manual",
            clock,
        )
    }
    const titled = (name: string, title: string, rssLink = blog) =>
        post(id(name), rssLink, {
            title,
            publishedAt: PAST,
            content: `<p>About ${name}</p>`,
        })
    const list = async (
        userId: string,
        scope: Parameters<typeof listPosts>[0]["scope"],
        filters = {},
    ) => {
        const page = await listPosts(
            { userId, scope, filters, page: { limit: 50 } },
            deps,
        )
        return {
            ids: page.items.map((item) => item.postId).sort(),
            count: page.first!.count,
            items: page.items,
        }
    }
    const rule = (phrase: string, scope: MuteScope = { kind: "all" }) =>
        createMuteRule(
            { userId: ada, phrase, scope, field: "title", duration: "forever" },
            deps,
        )
    return {
        storage,
        deps,
        id,
        ada,
        grace,
        blog,
        work,
        deep,
        events,
        announced,
        crawl,
        titled,
        list,
        rule,
        at: (hours: number) => (clock = hour(hours)),
    }
}

storageScenario(
    "a rule mutes a new Post for its reader only: not unread, no Notification, out of lists and Digests until shown",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, grace, id, blog, storage } = w
        const { ruleId } = await w.rule("giveaway")
        await w.crawl(
            blog,
            [w.titled("spam", "Big Giveaway"), w.titled("news", "News")],
            2,
        )

        const subscription = { list: "subscription", rssLink: blog } as const
        assert.deepEqual(
            w.announced.map((row) => [row.userId, row.postId]).sort(),
            [
                [ada, id("news")],
                [grace, id("news")],
                [grace, id("spam")],
            ],
        )
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 1)
        assert.equal(await storage.userPosts.countUnreadTotal(grace), 2)
        for (const scope of [
            subscription,
            { list: "topic", topicId: w.work },
            { list: "new" },
        ] as const) {
            const shown = await w.list(ada, scope)
            assert.deepEqual([shown.ids, shown.count], [[id("news")], 1])
        }
        assert.equal((await w.list(grace, subscription)).count, 2)

        const revealed = await w.list(ada, subscription, { showMuted: true })
        assert.equal(revealed.count, 2)
        const spam = revealed.items.find((item) => item.postId === id("spam"))
        assert.deepEqual(
            [spam?.read, spam?.muted],
            [true, { reason: "rule", ruleId, phrase: "giveaway" }],
        )

        const period = { start: hour(0), end: hour(100_000) }
        const digested = async (userId: string) =>
            (await storage.posts.listDiscoveredWhileSubscribed(userId, period))
                .map((found) => found.id)
                .sort()
        assert.deepEqual(await digested(ada), [id("news")])
        assert.deepEqual(await digested(grace), [id("news"), id("spam")])
    },
)

storageScenario(
    "a rule covers its Topic with the Topics inside it, or one Subscription, as they are when the Post arrives",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, id, blog, storage } = w
        await w.rule("alpha", { kind: "topic", topicId: w.work })
        w.at(1.5)
        await w.rule("beta", { kind: "subscription", rssLink: CHANNEL })
        const unread = async () =>
            (await storage.userPosts.listByUserAndLink(ada, blog))
                .filter((row) => row.readState === "unread")
                .map((row) => row.postId)
                .sort()
        await w.crawl(
            blog,
            [w.titled("a1", "Alpha one"), w.titled("b1", "Beta one")],
            2,
        )
        assert.deepEqual(await unread(), [id("b1")])

        // Out of the Topic, the Topic's rule no longer reaches new Posts.
        const tree = await storage.topics.load(ada)
        await storage.topics.save(
            tree,
            tree.moveSubscription(blog, { parentId: null }),
        )
        await w.crawl(blog, [w.titled("a2", "Alpha two")], 4)
        assert.deepEqual(await unread(), [id("a2"), id("b1")])

        // A deleted Topic leaves its rule, which then covers nothing.
        const moved = await storage.topics.load(ada)
        await storage.topics.save(moved, moved.deleteTopic(w.work))
        const listed = await listMuteRules(ada, w.deps)
        assert.deepEqual(
            listed.map(({ rule, scopeName }) => [rule.scope, scopeName]),
            [
                [{ kind: "subscription", rssLink: CHANNEL }, "Channel"],
                [{ kind: "topic", topicId: null }, undefined],
            ],
        )
        await w.crawl(blog, [w.titled("a3", "Alpha three")], 6)
        assert.ok((await unread()).includes(id("a3")))
    },
)

storageScenario(
    "a new rule mutes the unread Posts it matches at once, and Undo brings back exactly those",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, id, blog, storage } = w
        await w.crawl(
            blog,
            [
                w.titled("one", "Live now"),
                w.titled("two", "Live later"),
                w.titled("read", "Live before"),
                w.titled("other", "Delivery"),
            ],
            2,
        )
        await toggleUserPostRead(
            { userId: ada, postId: id("read"), read: true },
            w.deps,
        )
        w.events.length = 0
        const { ruleId, muted } = await w.rule("live", {
            kind: "topic",
            topicId: w.deep,
        })
        assert.equal(muted.count, 2)
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 1)
        assert.deepEqual(
            w.events.map(({ name }) => name),
            ["userPosts.readChanged", "unread.changed"],
        )
        const [listed] = await listMuteRules(ada, w.deps)
        assert.equal(listed?.mutedCount, 2)

        // One opened since is no longer part of the batch.
        await toggleUserPostRead(
            { userId: ada, postId: id("two"), read: true },
            w.deps,
        )
        const undone = await markPostsUnread(
            { userId: ada, batchId: muted.batchId },
            w.deps,
        )
        assert.equal(undone.count, 1)
        const one = await storage.userPosts.find(ada, id("one"))
        assert.deepEqual([one?.readState, one?.mute], ["unread", undefined])
        assert.equal(
            (await storage.userPosts.find(ada, id("two")))?.mute?.kind,
            "rule",
        )
        // The rule stays, for new Posts.
        assert.equal((await listMuteRules(ada, w.deps))[0]?.rule.id, ruleId)
    },
)

storageScenario(
    "a rule that reads the text finds a phrase the title doesn't have",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, blog } = w
        await w.crawl(blog, [w.titled("quiet", "Weekly")], 2)
        const { muted } = await createMuteRule(
            {
                userId: ada,
                phrase: "about",
                field: "titleAndText",
                scope: { kind: "all" },
                duration: "7d",
            },
            w.deps,
        )
        assert.equal(muted.count, 1)
    },
)

storageScenario(
    "an unmuted Post is a normal read Post, and one marked unread is unread",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, grace, id, blog, storage } = w
        await w.rule("x")
        await w.crawl(
            blog,
            ["a", "b", "c"].map((name) => w.titled(name, `X ${name}`)),
            2,
        )
        await unmutePost({ userId: ada, postId: id("a") }, w.deps)
        await toggleUserPostRead({ userId: ada, postId: id("b") }, w.deps)
        await toggleUserPostRead(
            { userId: ada, postId: id("c"), read: false },
            w.deps,
        )
        const states = await storage.userPosts.listByUserAndLink(ada, blog)
        assert.deepEqual(
            states.map((row) => [row.postId, row.readState, row.mute]).sort(),
            [
                [id("b"), "unread", undefined],
                [id("c"), "unread", undefined],
            ],
            "the unmuted Post is back at the default, so nothing is stored",
        )
        // The next crawl lists them again and mutes none.
        await w.crawl(
            blog,
            ["a", "b", "c", "d"].map((name) => w.titled(name, `X ${name}`)),
            4,
        )
        assert.equal(
            (await storage.userPosts.find(ada, id("a")))?.mute,
            undefined,
        )
        // Unmuting what isn't muted changes nothing.
        await unmutePost({ userId: grace, postId: id("a") }, w.deps)
        assert.equal(
            (await storage.userPosts.find(grace, id("a")))?.readState,
            "unread",
        )
    },
)

storageScenario(
    "Favorites and Later show a muted Post, and deleting its rule keeps it there",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, id, blog, storage } = w
        const { ruleId } = await w.rule("x")
        await w.crawl(blog, [w.titled("a", "X"), w.titled("b", "X")], 2)
        await toggleCollection(
            { userId: ada, postId: id("a"), collection: "later" },
            w.deps,
        )
        assert.deepEqual((await w.list(ada, { list: "later" })).ids, [id("a")])

        await assert.rejects(
            deleteMuteRule({ userId: w.grace, ruleId }, w.deps),
            MissingMuteRule,
        )
        assert.deepEqual(
            await deleteMuteRule({ userId: ada, ruleId }, w.deps),
            {
                unmuted: 2,
            },
        )
        assert.deepEqual(await listMuteRules(ada, w.deps), [])
        const shown = await w.list(ada, { list: "subscription", rssLink: blog })
        assert.deepEqual(shown.ids, [id("a"), id("b")])
        assert.ok(shown.items.every((item) => item.read && !item.muted))
        assert.equal(
            (await storage.userPosts.listByUserAndLink(ada, blog)).length,
            1,
        )
    },
)

storageScenario(
    "an expired rule mutes nothing new and keeps what it muted; renewed, it mutes again",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, id, blog, storage } = w
        w.at(1)
        const { ruleId } = await createMuteRule(
            {
                userId: ada,
                phrase: "x",
                field: "title",
                scope: { kind: "all" },
                duration: "7d",
            },
            w.deps,
        )
        const mutes = async (name: string) =>
            (await storage.userPosts.find(ada, id(name)))?.mute !== undefined
        await w.crawl(blog, [w.titled("a", "X")], 2)
        await w.crawl(blog, [w.titled("b", "X")], 24 * 8)
        assert.deepEqual([await mutes("a"), await mutes("b")], [true, false])
        await editMuteRule(
            {
                userId: ada,
                ruleId,
                phrase: "y",
                field: "title",
                scope: { kind: "all" },
                duration: "30d",
            },
            w.deps,
        )
        // Only future Posts follow the edited rule.
        assert.equal(await mutes("a"), true)
        await w.crawl(blog, [w.titled("c", "X"), w.titled("d", "Y")], 24 * 9)
        assert.deepEqual([await mutes("c"), await mutes("d")], [false, true])
    },
)

storageScenario("a rule's scope is the reader's own", async (scenario) => {
    const w = await world(scenario)
    const theirs = (scope: MuteScope) =>
        createMuteRule(
            {
                userId: w.grace,
                phrase: "x",
                field: "title",
                scope,
                duration: "7d",
            },
            w.deps,
        )
    await assert.rejects(
        theirs({ kind: "topic", topicId: w.work }),
        TopicNotFound,
    )
    await assert.rejects(
        theirs({
            kind: "subscription",
            rssLink: "https://example.com/none",
        }),
        NotSubscribed,
    )
    assert.deepEqual(await listMuteRules(w.grace, w.deps), [])
})

storageScenario(
    "a saved Digest leaves out Posts muted since",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, id, blog, storage } = w
        await w.crawl(blog, [w.titled("a", "X"), w.titled("b", "News")], 2)
        await storage.digests.create(
            new Digest({
                id: id("digest"),
                userId: ada,
                frequency: "daily",
                periodStart: hour(0),
                periodEnd: hour(24),
                createdAt: hour(24),
                posts: ["a", "b"].map((name) => ({
                    postId: id(name),
                    rssLink: blog,
                })),
            }),
        )
        await w.rule("x")
        const digest = await readDigest(
            { userId: ada, digestId: id("digest") },
            w.deps,
        )
        assert.deepEqual(
            digest.groups.flatMap((group) =>
                group.posts.map(({ post }) => post.id),
            ),
            [id("b")],
        )
        assert.equal(digest.digest.postCount, 1)
        const history = await storage.digests.listByUser(ada, { limit: 5 })
        assert.equal(history.items[0]?.postCount, 1)
    },
)

const [LONG, CLIP, LINKED, LATER] = [
    "long0000000",
    "clip0000000",
    "linked00000",
    "later000000",
] as const

storageScenario(
    "Hide Shorts mutes a Subscription's Shorts, now and on arrival, and gives them back when switched off",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, grace, id, storage } = w
        const asked: string[] = []
        const check: ShortsCheck = {
            async isShort(videoId) {
                asked.push(videoId)
                return videoId === CLIP
            },
        }
        const video = (name: string, link: string) => ({
            ...w.titled(name, name, CHANNEL),
            link,
        })
        const first = [
            video("long", watch(LONG)),
            video("clip", watch(CLIP)),
            video("linked", shorts(LINKED)),
        ]
        await w.crawl(CHANNEL, first, 2, check)
        // The link of the third already says it, and each is asked for once.
        assert.deepEqual(asked.sort(), [CLIP, LONG])
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 3)

        const hide = (hide: boolean, rssLink = CHANNEL) =>
            setHideShorts({ userId: ada, rssLink, hide }, w.deps)
        const { muted } = await hide(true)
        assert.equal(muted?.count, 2)
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 1)
        assert.equal(await storage.userPosts.countUnreadTotal(grace), 3)

        await w.crawl(
            CHANNEL,
            [...first, video("later", shorts(LATER))],
            4,
            check,
        )
        assert.equal(asked.length, 2)
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 1)
        const scope = { list: "subscription", rssLink: CHANNEL } as const
        const revealed = await w.list(ada, scope, { showMuted: true })
        assert.deepEqual(
            revealed.items.find((item) => item.postId === id("later"))?.muted,
            { reason: "short" },
        )
        assert.deepEqual((await w.list(ada, scope)).ids, [id("long")])

        assert.deepEqual(await hide(false), {})
        const back = await w.list(ada, scope)
        assert.equal(back.count, 4)
        assert.equal(back.items.filter((item) => !item.read).length, 1)
        await assert.rejects(hide(true, w.blog), ShortsNotSupported)
    },
)

storageScenario(
    "a video nobody can tell is a normal one, and is asked for again at the next refresh of its first day",
    async (scenario) => {
        const w = await world(scenario)
        const { ada, id, storage } = w
        await setHideShorts(
            { userId: ada, rssLink: CHANNEL, hide: true },
            w.deps,
        )
        const clip = { ...w.titled("clip", "Clip", CHANNEL), link: watch(CLIP) }
        const answers: (boolean | undefined)[] = [undefined, true, false]
        let asked = 0
        const check: ShortsCheck = {
            isShort: async () => answers[asked++],
        }
        await w.crawl(CHANNEL, [clip], 2, check)
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 1)
        const known = async () =>
            (await storage.posts.listByIds([id("clip")]))[0]?.isShort
        assert.equal(await known(), undefined)
        await w.crawl(CHANNEL, [clip], 4, check)
        assert.equal(await known(), true)
        await w.crawl(CHANNEL, [clip], 6, check)
        assert.equal(asked, 2)
    },
)
