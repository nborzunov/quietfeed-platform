import assert from "node:assert/strict"
import type { FeedFetcher } from "../../application/feeds/feedFetcher.js"
import {
    listPosts,
    markListRead,
    markPostsUnread,
    openPost,
} from "../../application/posts/postLists.js"
import { refreshSource } from "../../application/sources/refreshSource.js"
import { subscribeToSource } from "../../application/subscriptions/subscribeToSource.js"
import { unsubscribeFromSource } from "../../application/subscriptions/unsubscribeFromSource.js"
import { saveUserPostPlayback } from "../../application/userPosts/saveUserPostPlayback.js"
import { toggleCollection } from "../../application/userPosts/toggleCollection.js"
import { toggleUserPostRead } from "../../application/userPosts/toggleUserPostRead.js"
import type { Post } from "../../domain/posts/post.js"
import { Source } from "../../domain/sources/source.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import {
    MissingUserPost,
    type UserPost,
} from "../../domain/userPosts/userPost.js"
import { fetchedItems } from "../support/fetchedItems.js"
import { testUser } from "../support/testUser.js"
import {
    hoursAfter,
    PAST,
    post,
    storageScenario,
    type Scenario,
} from "./storageScenario.js"
import { featuresOff } from "../support/featuresOff.js"

/*
 * Per-user Post state is stored only when it differs from the default (read,
 * in no collection, no playback). Readers notice nothing: these scenarios run
 * the reader's use cases and check what they see and what is stored.
 */

/** A Source with 120 older Posts that nobody has state for yet, and two readers. */
async function world({ open, id, link }: Scenario) {
    const rssLink = link("videos")
    const [ada, grace] = [id("ada"), id("grace")]
    const video = (name: string, hoursAgo: number, source = rssLink) =>
        post(id(name), source, { publishedAt: hoursAfter(PAST, -hoursAgo) })
    const storage = await open({
        users: [testUser(ada), testUser(grace)],
        sources: [
            new Source({
                rssLink,
                title: "Channel",
                kind: "video",
                lastFetchAt: PAST,
            }),
        ],
        posts: Array.from({ length: 120 }, (_, index) => ({
            ...video(`old-${String(index).padStart(3, "0")}`, 10 + index),
            discoveredAt: PAST,
        })),
    })
    const deps = {
        ...featuresOff,
        ...storage,
        sourceLinks: { resolve: async (link: string) => link },
        now: () => new Date(),
    }
    /** The reader's stored states: [Post, read state], by Post. */
    const stored = async (userId: string, source = rssLink) =>
        (await storage.userPosts.listByUserAndLink(userId, source))
            .map((row) => [row.postId, row.readState])
            .sort()
    /** A crawl of the Source `hours` after the scenario's start finds `posts`. */
    const crawl = (posts: Post[], hours: number) =>
        refreshSource(
            rssLink,
            { ...deps, feeds: fetched(posts) },
            "manual",
            hoursAfter(PAST, hours),
        )
    const list = (
        userId: string,
        options: { cursor?: string; unreadOnly?: boolean } = {},
    ) =>
        listPosts(
            {
                userId,
                scope: { list: "subscription", rssLink },
                filters: { unreadOnly: options.unreadOnly ?? false },
                page: { limit: 50, cursor: options.cursor },
            },
            deps,
        )
    const subscribe = (userId: string) =>
        subscribeToSource({ userId, rawRssLink: rssLink }, deps)
    const unsubscribe = (userId: string) =>
        unsubscribeFromSource({ userId, rawRssLink: rssLink }, deps)
    return {
        storage,
        deps,
        rssLink,
        ada,
        grace,
        id,
        video,
        stored,
        crawl,
        list,
        subscribe,
        unsubscribe,
    }
}

function fetched(posts: Post[]): FeedFetcher {
    return {
        fetch: async () => ({
            title: "Channel",
            kind: "video",
            fetchedAt: PAST,
            items: fetchedItems(posts),
        }),
    }
}

storageScenario(
    "subscribing stores nothing, and every Post the Source has shows as read",
    async (scenario) => {
        const { storage, deps, ada, id, list, stored, subscribe } =
            await world(scenario)
        await subscribe(ada)
        assert.deepEqual(await stored(ada), [])

        const first = await list(ada)
        assert.equal(first.first?.count, 120)
        assert.equal(first.items.length, 50)
        assert.ok(first.items.every((item) => item.read))
        assert.equal(first.items[0]?.postId, id("old-000"))
        const second = await list(ada, { cursor: first.nextCursor! })
        assert.equal(second.items[0]?.postId, id("old-050"))
        const third = await list(ada, { cursor: second.nextCursor! })
        assert.deepEqual(
            [third.items[0]?.postId, third.items.length, third.nextCursor],
            [id("old-100"), 20, null],
        )

        assert.equal(await storage.userPosts.countUnreadTotal(ada), 0)
        assert.deepEqual((await list(ada, { unreadOnly: true })).items, [])
        const fresh = await listPosts(
            { userId: ada, scope: { list: "new" }, page: { limit: 50 } },
            deps,
        )
        assert.deepEqual(fresh.items, [])
    },
)

storageScenario(
    "a newly found Post becomes unread for every subscriber and reaches the new-Post hook in the same transaction",
    async (scenario) => {
        const w = await world(scenario)
        const { storage, ada, grace, id, rssLink } = w
        await w.subscribe(ada)
        await w.subscribe(grace)
        const recorded: UserPost[] = []
        await refreshSource(
            rssLink,
            {
                ...w.deps,
                feeds: fetched([w.video("old-000", 10), w.video("new", 1)]),
                newPosts: {
                    async record(created: readonly UserPost[]) {
                        // Still inside the crawl transaction: the Post and its rows are visible.
                        assert.ok(
                            (
                                await storage.posts.storedIds(rssLink, [
                                    id("new"),
                                ])
                            ).has(id("new")),
                        )
                        recorded.push(...created)
                        return { discovered: [], records: [] }
                    },
                    async announce() {},
                },
            },
            "manual",
            hoursAfter(PAST, 1),
        )

        assert.deepEqual(
            recorded
                .map((row) => [row.userId, row.postId, row.readState])
                .sort(),
            [
                [ada, id("new"), "unread"],
                [grace, id("new"), "unread"],
            ],
        )
        for (const userId of [ada, grace]) {
            assert.deepEqual(
                await w.stored(userId),
                [[id("new"), "unread"]],
                `${userId} gets only the new Post, unread`,
            )
            assert.equal(await storage.userPosts.countUnreadTotal(userId), 1)
        }
    },
)

storageScenario(
    "a crawl that sees an older Post again never makes it unread",
    async (scenario) => {
        const w = await world(scenario)
        await w.subscribe(w.ada)
        await w.crawl([w.video("old-000", 10)], 1)
        assert.equal(
            (await w.storage.userPosts.find(w.ada, w.id("old-000")))?.readState,
            "read",
        )
        assert.deepEqual(await w.stored(w.ada), [])
    },
)

storageScenario(
    "writes start from the default, and a state back at the default is not stored",
    async (scenario) => {
        const w = await world(scenario)
        const { storage, deps, ada, grace, id } = w
        await w.subscribe(ada)
        const setRead = (name: string, read?: boolean) =>
            toggleUserPostRead({ userId: ada, postId: id(name), read }, deps)
        const toggle = (name: string, collection: "favorite" | "later") =>
            toggleCollection(
                { userId: ada, postId: id(name), collection },
                deps,
            )

        assert.equal((await setRead("old-005")).readState, "unread")
        assert.deepEqual(await w.stored(ada), [[id("old-005"), "unread"]])
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 1)
        assert.equal((await setRead("old-005", true)).readState, "read")
        assert.deepEqual(await w.stored(ada), [])
        // Setting the default state again writes nothing.
        await setRead("old-006", true)
        assert.deepEqual(await w.stored(ada), [])

        const favorite = await toggle("old-007", "favorite")
        assert.ok(favorite.favoriteAt)
        assert.equal(favorite.readState, "read")
        assert.ok((await toggle("old-008", "later")).laterAt)
        const favorites = await listPosts(
            { userId: ada, scope: { list: "favorite" }, page: { limit: 50 } },
            deps,
        )
        assert.deepEqual(
            favorites.items.map((item) => item.postId),
            [id("old-007")],
        )

        const { userPost, finished } = await saveUserPostPlayback(
            {
                userId: ada,
                postId: id("old-009"),
                position: 120,
                duration: 600,
            },
            deps,
        )
        assert.equal(finished, false)
        assert.equal(userPost.readState, "read")
        assert.equal(userPost.playback?.position, 120)
        const opened = await openPost(
            { userId: ada, postId: id("old-009") },
            deps,
        )
        assert.equal(opened.playback?.position, 120)
        assert.deepEqual(await w.stored(ada), [
            [id("old-007"), "read"],
            [id("old-008"), "read"],
            [id("old-009"), "read"],
        ])

        await toggle("old-007", "favorite")
        await toggle("old-008", "later")
        assert.deepEqual(
            await w.stored(ada),
            [[id("old-009"), "read"]],
            "only the Post with playback keeps a row",
        )

        // A reader who doesn't follow the Source has no state to write.
        await assert.rejects(
            toggleCollection(
                { userId: grace, postId: id("old-001"), collection: "later" },
                deps,
            ),
            MissingUserPost,
        )
    },
)

storageScenario(
    "Mark all as read and its Undo cover a Subscription's unread Posts",
    async (scenario) => {
        const w = await world(scenario)
        const { storage, deps, ada, rssLink } = w
        await w.subscribe(ada)
        await w.crawl([w.video("new-1", 1), w.video("new-2", 2)], 1)
        const first = await w.list(ada, { unreadOnly: true })
        assert.equal(first.items.length, 2)

        const { batchId, count } = await markListRead(
            {
                userId: ada,
                scope: { list: "subscription", rssLink },
                filters: { unreadOnly: true },
                foundBefore: first.first!.foundBefore,
            },
            deps,
        )
        assert.equal(count, 2)
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 0)
        assert.deepEqual(
            await markPostsUnread({ userId: ada, batchId }, deps),
            { count: 2 },
        )
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 2)
    },
)

storageScenario(
    "only the latest Mark all as read that changed something keeps rows for its Undo",
    async (scenario) => {
        const w = await world(scenario)
        const { deps, ada, id } = w
        await w.subscribe(ada)
        const markAll = async () => {
            const { first } = await listPosts(
                { userId: ada, scope: { list: "new" }, page: { limit: 50 } },
                deps,
            )
            return markListRead(
                {
                    userId: ada,
                    scope: { list: "new" },
                    foundBefore: first!.foundBefore,
                },
                deps,
            )
        }
        const undo = (batchId: string) =>
            markPostsUnread({ userId: ada, batchId }, deps)

        // One Post marked unread by hand, one found by a crawl.
        await toggleUserPostRead({ userId: ada, postId: id("old-001") }, deps)
        await w.crawl([w.video("a", 1)], 1)
        const earlier = await markAll()
        const keptForUndo = [
            [id("a"), "read"],
            [id("old-001"), "read"],
        ]
        assert.deepEqual(await w.stored(ada), keptForUndo)
        // A marking that changes nothing keeps the earlier Undo.
        assert.equal((await markAll()).count, 0)
        assert.deepEqual(await w.stored(ada), keptForUndo)

        await w.crawl([w.video("b", 0.5)], 2)
        const latest = await markAll()
        assert.deepEqual(await w.stored(ada), [[id("b"), "read"]])
        assert.deepEqual(await undo(earlier.batchId), { count: 0 })
        assert.deepEqual(await undo(latest.batchId), { count: 1 })
        assert.deepEqual(await w.stored(ada), [[id("b"), "unread"]])
    },
)

storageScenario(
    "Favorites and Later from an unsubscribed Source stay visible and openable",
    async (scenario) => {
        const w = await world(scenario)
        const { deps, ada, id } = w
        await w.subscribe(ada)
        const saved = { favorite: id("old-001"), later: id("old-002") }
        for (const collection of ["favorite", "later"] as const)
            await toggleCollection(
                { userId: ada, postId: saved[collection], collection },
                deps,
            )
        await w.unsubscribe(ada)

        for (const list of ["favorite", "later"] as const) {
            const page = await listPosts(
                { userId: ada, scope: { list }, page: { limit: 50 } },
                deps,
            )
            assert.deepEqual(
                page.items.map((item) => [item.postId, item.subscribed]),
                [[saved[list], false]],
            )
        }
        const opened = await openPost(
            { userId: ada, postId: saved.favorite },
            deps,
        )
        assert.equal(opened.subscribed, false)
        // A Post the reader had before unsubscribing still opens and changes.
        const history = await openPost(
            { userId: ada, postId: id("old-050") },
            deps,
        )
        assert.equal(history.read, true)
    },
)

storageScenario(
    "Posts found while unsubscribed are read after resubscribing and not the reader's before it",
    async (scenario) => {
        const w = await world(scenario)
        const { storage, deps, ada, grace, id } = w
        const open = (userId: string, name: string) =>
            openPost({ userId, postId: id(name) }, deps)
        await w.subscribe(ada)
        await toggleUserPostRead({ userId: ada, postId: id("old-003") }, deps)
        await w.unsubscribe(ada)

        await storage.posts.saveAll([w.video("while-away", 0)])
        await assert.rejects(open(ada, "while-away"), MissingUserPost)
        await assert.rejects(
            toggleCollection(
                {
                    userId: ada,
                    postId: id("while-away"),
                    collection: "favorite",
                },
                deps,
            ),
            MissingUserPost,
        )
        await assert.rejects(open(grace, "old-000"), MissingUserPost)

        await w.subscribe(ada)
        assert.equal((await open(ada, "while-away")).read, true)
        // Resubscribing keeps earlier states (ADR 0001).
        assert.equal(
            (await storage.userPosts.find(ada, id("old-003")))?.readState,
            "unread",
        )
        assert.equal(await storage.userPosts.countUnreadTotal(ada), 1)
    },
)

storageScenario(
    "a Post another Source stored first stays there: no unread row, no new-Post signal, not in this Source's Posts",
    async (scenario) => {
        const w = await world(scenario)
        const { storage, grace, id, rssLink } = w
        const tagFeed = scenario.link("tag")
        await storage.sources.save(
            new Source({ rssLink: tagFeed, title: "Tag", lastFetchAt: PAST }),
        )
        await storage.subscriptions.create(
            new Subscription({ userId: grace, rssLink: tagFeed }),
        )
        const signalled: string[] = []
        const crawl = (hours: number) =>
            refreshSource(
                tagFeed,
                {
                    ...w.deps,
                    feeds: fetched([
                        w.video("old-000", 10, tagFeed),
                        w.video("tag-new", 1, tagFeed),
                    ]),
                    newPosts: {
                        async record(created: readonly UserPost[]) {
                            signalled.push(...created.map((row) => row.postId))
                            return { discovered: [], records: [] }
                        },
                        async announce() {},
                    },
                },
                "automatic",
                hoursAfter(PAST, hours),
            )

        assert.deepEqual(
            (await crawl(1)).map((item) => item.id),
            [id("tag-new")],
        )
        assert.deepEqual(await w.stored(grace, tagFeed), [
            [id("tag-new"), "unread"],
        ])
        assert.equal(
            (await storage.posts.listByIds([id("old-000")]))[0]?.rssLink,
            rssLink,
        )

        // Crawling again finds nothing new, so the Source backs off.
        await crawl(30)
        assert.equal(
            (await storage.sources.findByLink(tagFeed))?.refresh.state
                .emptyCount,
            1,
        )
        assert.equal(await storage.userPosts.countUnreadTotal(grace), 1)
        assert.deepEqual(signalled, [id("tag-new")])
    },
)
