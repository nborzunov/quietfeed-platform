import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { and, eq } from "drizzle-orm"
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
import { Post } from "../../domain/posts/post.js"
import { MissingUserPost } from "../../domain/userPosts/userPost.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import { DatabaseHandle } from "../db/databaseHandle.js"
import * as schema from "../db/schema.js"
import { PostgresPostRepository } from "../posts/postgresPostRepository.js"
import { PostgresSourceHistoryRepository } from "../sources/postgresSourceHistoryRepository.js"
import { PostgresSourceRepository } from "../sources/postgresSourceRepository.js"
import { PostgresSubscriptionRepository } from "../subscriptions/postgresSubscriptionRepository.js"
import { PostgresTopicRepository } from "../topics/postgresTopicRepository.js"
import { PostgresUserPostRepository } from "./postgresUserPostRepository.js"

/*
 * The PostgreSQL side of per-user Post state stored only when it differs from
 * the default: the reader's use cases over the real repositories.
 */

const { skip, connect } = postgresTestDatabase()
const hour = 60 * 60 * 1000

async function world() {
    const { db, handle } = await connect()
    const run = randomUUID()
    const rssLink = `https://example.com/${run}/videos.xml`
    const users = [`ada-${run}`, `grace-${run}`] as const
    const now = new Date()
    const found = new Date(now.getTime() - hour)
    await db.insert(schema.users).values(
        users.map((id) => ({
            id,
            email: `${id}@example.com`,
            createdAt: now,
        })),
    )
    await db
        .insert(schema.sources)
        .values({ rssLink, kind: "video", lastFetchAt: now })
    const post = (id: string, hoursAgo: number) =>
        new Post({
            id: `${run}-${id}`,
            rssLink,
            title: `Title ${id}`,
            link: `https://example.com/${id}`,
            publishedAt: new Date(now.getTime() - hoursAgo * hour),
            content: "c",
            contentSnippet: "s",
            summary: "s",
        })
    const history = Array.from({ length: 120 }, (_, index) =>
        post(`old-${String(index).padStart(3, "0")}`, 10 + index),
    )
    await db.insert(schema.posts).values(
        history.map((item) => ({
            id: item.id,
            rssLink,
            title: item.title,
            link: item.link,
            pubDate: item.publishedAt!,
            content: "c",
            contentSnippet: "s",
            summary: "s",
            discoveredAt: found,
        })),
    )
    const deps = {
        sources: new PostgresSourceRepository(handle),
        sourceHistories: new PostgresSourceHistoryRepository(handle),
        posts: new PostgresPostRepository(handle),
        subscriptions: new PostgresSubscriptionRepository(handle),
        userPosts: new PostgresUserPostRepository(handle),
        topics: new PostgresTopicRepository(handle),
        transaction: handle.transaction.bind(handle),
        sourceLinks: { resolve: async () => rssLink },
        now: () => new Date(),
    }
    const stored = async (userId: string) =>
        (
            await db
                .select()
                .from(schema.userPosts)
                .where(
                    and(
                        eq(schema.userPosts.userId, userId),
                        eq(schema.userPosts.rssLink, rssLink),
                    ),
                )
                .orderBy(schema.userPosts.postId)
        ).map((row) => [row.postId.slice(run.length + 1), row.readState])
    const crawl = (posts: Post[]): FeedFetcher => ({
        fetch: async () => ({
            title: "Channel",
            kind: "video",
            fetchedAt: new Date(),
            items: fetchedItems(posts),
        }),
    })
    const id = (name: string) => `${run}-${name}`
    return { db, deps, users, history, post, stored, crawl, id, rssLink }
}

test(
    "PostgreSQL: subscribing stores nothing and a Subscription pages its Source's Posts as read",
    { skip },
    async () => {
        const { deps, users, stored, id, rssLink } = await world()
        const [ada] = users
        await subscribeToSource({ userId: ada, rawRssLink: rssLink }, deps)
        assert.deepEqual(await stored(ada), [])

        const list = (cursor?: string) =>
            listPosts(
                {
                    userId: ada,
                    scope: { list: "subscription", rssLink },
                    page: { limit: 50, cursor },
                },
                deps,
            )
        const first = await list()
        assert.equal(first.first?.count, 120)
        assert.equal(first.items[0]?.postId, id("old-000"))
        assert.ok(first.items.every((item) => item.read))
        const third = await list((await list(first.nextCursor!)).nextCursor!)
        assert.deepEqual(
            [third.items[0]?.postId, third.items.length, third.nextCursor],
            [id("old-100"), 20, null],
        )
        assert.equal(await deps.userPosts.countUnreadTotal(ada), 0)
    },
)

test(
    "PostgreSQL: a crawl makes only Posts it stores for the first time unread, for every subscriber",
    { skip },
    async () => {
        const { deps, users, stored, crawl, post, rssLink } = await world()
        for (const userId of users)
            await subscribeToSource({ userId, rawRssLink: rssLink }, deps)
        await refreshSource(
            rssLink,
            { ...deps, feeds: crawl([post("old-000", 10), post("new", 1)]) },
            "manual",
            new Date(Date.now() + hour),
        )
        for (const userId of users) {
            assert.deepEqual(await stored(userId), [["new", "unread"]])
            assert.equal(await deps.userPosts.countUnreadTotal(userId), 1)
        }
    },
)

test(
    "PostgreSQL: writes start from the default and a state back at the default is not stored",
    { skip },
    async () => {
        const { deps, users, stored, id, rssLink } = await world()
        const [ada] = users
        await subscribeToSource({ userId: ada, rawRssLink: rssLink }, deps)

        const unread = await toggleUserPostRead(
            { userId: ada, postId: id("old-005") },
            deps,
        )
        assert.equal(unread.readState, "unread")
        assert.deepEqual(await stored(ada), [["old-005", "unread"]])
        await toggleUserPostRead(
            { userId: ada, postId: id("old-005"), read: true },
            deps,
        )
        await toggleUserPostRead(
            { userId: ada, postId: id("old-006"), read: true },
            deps,
        )
        assert.deepEqual(await stored(ada), [])

        const favorite = await toggleCollection(
            { userId: ada, postId: id("old-007"), collection: "favorite" },
            deps,
        )
        assert.ok(favorite.favoriteAt)
        assert.equal(favorite.readState, "read")
        await toggleCollection(
            { userId: ada, postId: id("old-008"), collection: "later" },
            deps,
        )
        const { userPost } = await saveUserPostPlayback(
            {
                userId: ada,
                postId: id("old-009"),
                position: 120,
                duration: 600,
            },
            deps,
        )
        assert.equal(userPost.playback?.position, 120)
        assert.equal(
            (await openPost({ userId: ada, postId: id("old-009") }, deps))
                .playback?.position,
            120,
        )
        assert.deepEqual(await stored(ada), [
            ["old-007", "read"],
            ["old-008", "read"],
            ["old-009", "read"],
        ])
        await toggleCollection(
            { userId: ada, postId: id("old-007"), collection: "favorite" },
            deps,
        )
        await toggleCollection(
            { userId: ada, postId: id("old-008"), collection: "later" },
            deps,
        )
        assert.deepEqual(await stored(ada), [["old-009", "read"]])

        // Another reader's state never changes this one's.
        await assert.rejects(
            toggleCollection(
                {
                    userId: users[1],
                    postId: id("old-001"),
                    collection: "later",
                },
                deps,
            ),
            MissingUserPost,
        )
    },
)

test(
    "PostgreSQL: Favorites outlive unsubscribing, and Posts found since are not the reader's until they resubscribe",
    { skip },
    async () => {
        const { db, deps, users, id, rssLink } = await world()
        const [ada] = users
        await subscribeToSource({ userId: ada, rawRssLink: rssLink }, deps)
        await toggleCollection(
            { userId: ada, postId: id("old-001"), collection: "favorite" },
            deps,
        )
        await unsubscribeFromSource({ userId: ada, rawRssLink: rssLink }, deps)
        await db.insert(schema.posts).values({
            id: id("while-away"),
            rssLink,
            title: "While away",
            link: "https://example.com/while-away",
            content: "c",
            contentSnippet: "s",
            summary: "s",
            discoveredAt: new Date(Date.now() + hour),
        })

        const favorites = await listPosts(
            { userId: ada, scope: { list: "favorite" }, page: { limit: 50 } },
            deps,
        )
        assert.deepEqual(
            favorites.items.map((item) => [item.postId, item.subscribed]),
            [[id("old-001"), false]],
        )
        assert.equal(
            (await openPost({ userId: ada, postId: id("old-050") }, deps)).read,
            true,
        )
        await assert.rejects(
            openPost({ userId: ada, postId: id("while-away") }, deps),
            MissingUserPost,
        )

        await subscribeToSource({ userId: ada, rawRssLink: rssLink }, deps)
        assert.equal(
            (await openPost({ userId: ada, postId: id("while-away") }, deps))
                .read,
            true,
        )
        assert.equal(await deps.userPosts.countUnreadTotal(ada), 0)
    },
)

test(
    "PostgreSQL: only the latest Mark all as read keeps rows for its Undo",
    { skip },
    async () => {
        const { deps, users, stored, crawl, post, rssLink } = await world()
        const [ada] = users
        await subscribeToSource({ userId: ada, rawRssLink: rssLink }, deps)
        const crawlAt = (posts: Post[], hours: number) =>
            refreshSource(
                rssLink,
                { ...deps, feeds: crawl(posts) },
                "manual",
                new Date(Date.now() + hours * hour),
            )
        const markAll = async () => {
            const first = await listPosts(
                { userId: ada, scope: { list: "new" }, page: { limit: 50 } },
                deps,
            )
            return markListRead(
                {
                    userId: ada,
                    scope: { list: "new" },
                    foundBefore: first.first!.foundBefore,
                },
                deps,
            )
        }
        await crawlAt([post("a", 1)], 1)
        const earlier = await markAll()
        assert.deepEqual(await stored(ada), [["a", "read"]], "kept for Undo")
        // A marking that changes nothing keeps the earlier Undo.
        assert.equal((await markAll()).count, 0)
        assert.deepEqual(await stored(ada), [["a", "read"]])
        await crawlAt([post("b", 0.5)], 2)
        const latest = await markAll()
        assert.deepEqual(await stored(ada), [["b", "read"]])
        assert.deepEqual(
            await markPostsUnread(
                { userId: ada, batchId: earlier.batchId },
                deps,
            ),
            { count: 0 },
        )
        assert.deepEqual(
            await markPostsUnread(
                { userId: ada, batchId: latest.batchId },
                deps,
            ),
            { count: 1 },
        )
        assert.deepEqual(await stored(ada), [["b", "unread"]])
    },
)

test(
    "PostgreSQL: a Post another Source also lists stays with the Source that first stored it",
    { skip },
    async () => {
        const { db, deps, post, id, rssLink } = await world()
        const other = `https://example.com/${randomUUID()}/other.xml`
        await db
            .insert(schema.sources)
            .values({ rssLink: other, lastFetchAt: new Date() })
        const elsewhere = new Post({
            ...post("old-001", 1),
            rssLink: other,
            title: "Changed elsewhere",
        })
        assert.deepEqual(await deps.posts.saveAll([elsewhere]), [])
        const [stored] = await deps.posts.listByIds([id("old-001")])
        assert.deepEqual(
            [stored?.rssLink, stored?.title],
            [rssLink, "Title old-001"],
        )
        // Its own Source still updates it.
        await deps.posts.saveAll([
            new Post({ ...post("old-001", 1), title: "Renamed" }),
        ])
        assert.equal(
            (await deps.posts.listByIds([id("old-001")]))[0]?.title,
            "Renamed",
        )
    },
)

test(
    "PostgreSQL: saving playback with nothing stored waits for, and is not undone by, a concurrent write",
    { skip },
    async () => {
        const { deps, users, id, rssLink } = await world()
        const [ada] = users
        await subscribeToSource({ userId: ada, rawRssLink: rssLink }, deps)
        // Its own handle: outside this request's transaction, on another connection.
        const { db } = await connect()
        const other = new PostgresUserPostRepository(
            new DatabaseHandle(db, db.$client),
        )
        let concurrent: Promise<unknown> | undefined
        const saved = await deps.userPosts.savePlayback(
            ada,
            id("old-003"),
            (current) => {
                // Another request marks it unread while this one holds the row.
                concurrent = other.toggle(ada, id("old-003"), "read")
                return current.recordPlayback(
                    { position: 30, duration: 600 },
                    new Date(),
                    "video",
                )
            },
        )
        assert.equal(saved?.readState, "read")
        await concurrent
        const final = await deps.userPosts.find(ada, id("old-003"))
        assert.equal(final?.readState, "unread")
        assert.equal(final?.playback?.position, 30)
    },
)
