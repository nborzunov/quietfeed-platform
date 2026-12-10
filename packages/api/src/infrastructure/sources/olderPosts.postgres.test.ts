import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq, sql } from "drizzle-orm"
import type { OlderPostsReaders } from "../../application/feeds/olderPostsReader.js"
import {
    failOlderPosts,
    loadOlderPostsPage,
    nextPageJob,
    olderPostsHook,
    type OlderPostsDeps,
    type OlderPostsPageJob,
} from "../../application/sources/olderPosts.js"
import { refreshSource } from "../../application/sources/refreshSource.js"
import { subscribeToSource } from "../../application/subscriptions/subscribeToSource.js"
import { Post } from "../../domain/posts/post.js"
import { OLDER_POSTS_RETRY_AFTER_MS } from "../../domain/sources/sourceHistory.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import * as schema from "../db/schema.js"
import { PostgresPostRepository } from "../posts/postgresPostRepository.js"
import { PostgresSubscriptionRepository } from "../subscriptions/postgresSubscriptionRepository.js"
import { PostgresUserPostRepository } from "../userPosts/postgresUserPostRepository.js"
import { PostgresSourceHistoryRepository } from "./postgresSourceHistoryRepository.js"
import { PostgresSourceRepository } from "./postgresSourceRepository.js"

/*
 * The PostgreSQL side of loading a Source's older Posts: the first
 * Subscription starts one load, each page commits with its progress, and
 * loaded Posts are stored once, without per-user rows or a discovery time.
 */

const { skip, connect } = postgresTestDatabase()

async function world(historyLength = 120) {
    const { db, handle } = await connect()
    const run = randomUUID()
    const rssLink = `https://www.youtube.com/feeds/videos.xml?channel_id=UC${run}`
    const users = [`ada-${run}`, `grace-${run}`] as const
    const now = new Date()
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
    const history = Array.from(
        { length: historyLength },
        (_, index) =>
            new Post({
                id: `${run}-${String(index).padStart(4, "0")}`,
                rssLink,
                title: `Video ${index}`,
                link: `https://www.youtube.com/watch?v=${index}`,
                publishedAt: new Date(now.getTime() - (index + 1) * 3_600_000),
                content: "",
                contentSnippet: "",
                summary: "",
            }),
    )
    const reads: (string | undefined)[] = []
    const readers: OlderPostsReaders = {
        readerFor: () => ({
            async readPage(_link, cursor) {
                reads.push(cursor)
                const start = cursor ? Number(cursor) : 0
                const end = start + 50
                return {
                    items: fetchedItems(history.slice(start, end)),
                    ...(end < history.length ? { next: String(end) } : {}),
                }
            },
        }),
    }
    const queued: OlderPostsPageJob[] = []
    const clock = { now }
    const repositories = {
        sources: new PostgresSourceRepository(handle),
        posts: new PostgresPostRepository(handle),
        subscriptions: new PostgresSubscriptionRepository(handle),
        userPosts: new PostgresUserPostRepository(handle),
        sourceHistories: new PostgresSourceHistoryRepository(handle),
        transaction: <T>(work: () => Promise<T>) => handle.transaction(work),
    }
    const deps: OlderPostsDeps = {
        histories: repositories.sourceHistories,
        posts: repositories.posts,
        readers,
        queue: {
            async enqueuePage(job) {
                queued.push(job)
            },
            async pageFailed() {
                return false
            },
            async hurryPage(job) {
                queued.push(job)
            },
        },
        transaction: repositories.transaction,
        cap: 1_000,
        log: { info() {}, warn() {} },
        now: () => clock.now,
    }
    const hook = olderPostsHook({
        ...deps,
        subscriptions: repositories.subscriptions,
    })
    return {
        db,
        run,
        rssLink,
        users,
        now,
        clock,
        history,
        reads,
        queued,
        repositories,
        deps,
        subscribe(userId: string) {
            return subscribeToSource(
                { rawRssLink: rssLink, userId },
                {
                    ...repositories,
                    sourceLinks: { resolve: async (link: string) => link },
                    olderPosts: hook,
                },
            )
        },
        async drain() {
            for (;;) {
                const job = queued.shift()
                if (!job) return
                await loadOlderPostsPage(job, deps)
            }
        },
    }
}

test("concurrent first subscribers start one load", { skip }, async () => {
    const w = await world()
    await Promise.all(w.users.map((userId) => w.subscribe(userId)))

    const rows = await w.db
        .select()
        .from(schema.sourceHistories)
        .where(eq(schema.sourceHistories.rssLink, w.rssLink))
    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.state, "loading")
    assert.deepEqual(
        w.queued.map(({ rssLink, page }) => ({ rssLink, page })),
        [{ rssLink: w.rssLink, page: 0 }],
    )
})

test(
    "pages commit with their progress; loaded Posts have no per-user rows and no discovery time",
    { skip },
    async () => {
        const w = await world()
        await w.subscribe(w.users[0])
        await w.drain()

        const [row] = await w.db
            .select()
            .from(schema.sourceHistories)
            .where(eq(schema.sourceHistories.rssLink, w.rssLink))
        assert.equal(row?.state, "complete")
        assert.equal(row?.pages, 3)
        assert.equal(row?.loaded, 120)
        assert.equal(row?.cursor, null)
        const posts = await w.db
            .select()
            .from(schema.posts)
            .where(eq(schema.posts.rssLink, w.rssLink))
        assert.equal(posts.length, 120)
        assert.ok(posts.every((post) => post.discoveredAt === null))
        const rows = await w.db
            .select()
            .from(schema.userPosts)
            .where(eq(schema.userPosts.userId, w.users[0]))
        assert.deepEqual(rows, [])
        const unread = await w.repositories.userPosts.countUnreadByLinks(
            w.users[0],
            [w.rssLink],
        )
        assert.equal(unread.get(w.rssLink) ?? 0, 0)
    },
)

test(
    "a Post polling stored first keeps its row; two runs of one page store it once",
    { skip },
    async () => {
        const w = await world()
        await w.subscribe(w.users[0])
        await refreshSource(
            w.rssLink,
            {
                ...w.repositories,
                feeds: {
                    fetch: async () => ({
                        title: "Channel",
                        fetchedAt: w.now,
                        items: fetchedItems(w.history.slice(0, 15)),
                    }),
                },
            },
            "manual",
        )
        const [polled] = await w.db
            .select()
            .from(schema.posts)
            .where(eq(schema.posts.id, w.history[3]!.id))

        const job = w.queued.shift()!
        const results = await Promise.all([
            loadOlderPostsPage(job, w.deps),
            loadOlderPostsPage(job, w.deps),
        ])
        assert.deepEqual(results.map((result) => result.status).sort(), [
            "skipped",
            "stored",
        ])
        const [row] = await w.db
            .select()
            .from(schema.sourceHistories)
            .where(eq(schema.sourceHistories.rssLink, w.rssLink))
        assert.equal(row?.pages, 1)
        assert.equal(row?.loaded, 50)
        const [kept] = await w.db
            .select()
            .from(schema.posts)
            .where(eq(schema.posts.id, w.history[3]!.id))
        assert.deepEqual(kept?.discoveredAt, polled?.discoveredAt)
        assert.notEqual(kept?.discoveredAt, null)

        await w.drain()
        const posts = await w.db
            .select({ id: schema.posts.id })
            .from(schema.posts)
            .where(eq(schema.posts.rssLink, w.rssLink))
        assert.equal(posts.length, 120)
    },
)

test(
    "a resubscription after every subscriber left starts no second load",
    { skip },
    async () => {
        const w = await world(10)
        await w.subscribe(w.users[0])
        await w.drain()
        await w.db
            .update(schema.subscriptions)
            .set({ removedAt: new Date() })
            .where(eq(schema.subscriptions.rssLink, w.rssLink))

        await w.subscribe(w.users[1])

        assert.deepEqual(w.queued, [])
        assert.deepEqual(w.reads, [undefined])
    },
)

test(
    "a Source erased with its last subscriber takes its load with it",
    { skip },
    async () => {
        const w = await world(10)
        await w.subscribe(w.users[0])
        await w.drain()
        await w.db
            .delete(schema.posts)
            .where(eq(schema.posts.rssLink, w.rssLink))
        await w.db
            .delete(schema.subscriptions)
            .where(eq(schema.subscriptions.rssLink, w.rssLink))
        await w.db
            .delete(schema.sources)
            .where(eq(schema.sources.rssLink, w.rssLink))

        assert.equal(await w.repositories.sourceHistories.find(w.rssLink), null)
    },
)

test(
    "a page locks its Source before its load, in the order account erasure takes them",
    { skip },
    async () => {
        const w = await world(10)
        await w.subscribe(w.users[0])
        const { handle } = await connect()
        const gate = () => {
            let open!: () => void
            const opened = new Promise<void>((resolve) => {
                open = resolve
            })
            return { open, opened }
        }
        const historyHeld = gate()
        const releaseHistory = gate()
        // Another transaction holds the load row, so the page waits on it.
        const holder = handle.transaction(async () => {
            await w.repositories.sourceHistories.find(w.rssLink)
            await handle.current.execute(
                sql`select 1 from source_histories where rss_link = ${w.rssLink} for update`,
            )
            historyHeld.open()
            await releaseHistory.opened
        })
        await historyHeld.opened
        const page = handle.transaction(() =>
            w.repositories.sourceHistories.lockForPage(w.rssLink),
        )
        try {
            // While it waits on the load row, the page already holds its Source:
            // erasure's first step, `sources … FOR UPDATE`, cannot take it.
            await waitFor(async () => {
                await assert.rejects(
                    w.db.execute(
                        sql`select 1 from sources where rss_link = ${w.rssLink} for update nowait`,
                    ),
                    (error: Error) => {
                        assert.match(
                            String(error.cause),
                            /could not obtain lock/,
                        )
                        return true
                    },
                )
            })
        } finally {
            releaseHistory.open()
        }
        await holder
        assert.equal((await page)?.rssLink, w.rssLink)
    },
)

async function waitFor(check: () => Promise<void>, timeoutMs = 5_000) {
    const deadline = Date.now() + timeoutMs
    for (;;) {
        try {
            await check()
            return
        } catch (error) {
            if (Date.now() > deadline) throw error
            await new Promise((resolve) => setTimeout(resolve, 25))
        }
    }
}

test(
    "a failed load is listed for its retry a day later and resumes from its stored cursor",
    { skip },
    async () => {
        const w = await world(120)
        await w.subscribe(w.users[0])
        await loadOlderPostsPage(w.queued.shift()!, w.deps)
        const loading = await w.repositories.sourceHistories.find(w.rssLink)
        await failOlderPosts(nextPageJob(loading!), "quotaExceeded", w.deps)

        const failed = await w.repositories.sourceHistories.find(w.rssLink)
        assert.equal(failed?.state, "failed")
        assert.equal(failed?.cursor, "50")
        // The failure time round-trips to the millisecond: it names the retry job.
        assert.equal(failed?.failedAt, w.now.getTime())
        const listed = async (before: Date) =>
            (
                await w.repositories.sourceHistories.listFailedBefore(
                    before,
                    10_000,
                )
            ).some((history) => history.rssLink === w.rssLink)
        assert.equal(await listed(new Date(w.now.getTime() - 1)), false)
        assert.equal(await listed(w.now), true)

        w.clock.now = new Date(w.now.getTime() + OLDER_POSTS_RETRY_AFTER_MS)
        w.queued.length = 0
        const result = await loadOlderPostsPage(nextPageJob(failed!), w.deps)

        assert.equal(result.status, "stored")
        assert.deepEqual(w.reads, [undefined, "50"])
        const resumed = await w.repositories.sourceHistories.find(w.rssLink)
        assert.equal(resumed?.state, "loading")
        assert.equal(resumed?.loaded, 100)
        assert.equal(resumed?.error, undefined)
        assert.equal(await listed(w.clock.now), false)
        await w.drain()
        assert.equal(
            (await w.repositories.sourceHistories.find(w.rssLink))?.state,
            "complete",
        )
    },
)

test(
    "a feed that drops a recent item never brings back the Post the crawl's cap left out",
    { skip },
    async () => {
        const w = await world(4)
        const crawl = (items: Post[], at: Date) =>
            refreshSource(
                w.rssLink,
                {
                    ...w.repositories,
                    feeds: {
                        fetch: async () => ({
                            title: "Channel",
                            fetchedAt: at,
                            items: fetchedItems(items),
                        }),
                    },
                    olderPostsCap: 3,
                },
                "manual",
                at,
            )
        const oldest = w.history[3]!.id
        await crawl(w.history, new Date(w.now.getTime() + 600_000))
        await crawl(w.history.slice(1), new Date(w.now.getTime() + 1_200_000))

        const stored = (await w.repositories.posts.listByLink(w.rssLink)).map(
            (post) => post.id,
        )
        assert.equal(stored.length, 3)
        assert.ok(!stored.includes(oldest))
    },
)

test(
    "the n-th newest publication time: none below rank 1 or past the Source's dated Posts",
    { skip },
    async () => {
        const w = await world(3)
        await w.repositories.posts.saveAll(w.history)
        const posts = w.repositories.posts

        assert.equal(await posts.newestPublishedAt(w.rssLink, 0), undefined)
        assert.deepEqual(
            await posts.newestPublishedAt(w.rssLink, 1),
            w.history[0]!.publishedAt,
        )
        assert.deepEqual(
            await posts.newestPublishedAt(w.rssLink, 3),
            w.history[2]!.publishedAt,
        )
        assert.equal(await posts.newestPublishedAt(w.rssLink, 4), undefined)
    },
)

test(
    "finding the cap-th newest publication time walks the Source's publication index",
    { skip },
    async () => {
        const w = await world(3)
        await w.repositories.posts.saveAll(w.history)
        // The query `PostgresPostRepository.newestPublishedAt` sends.
        const text = await w.db.transaction(async (tx) => {
            await tx.execute(sql`set local enable_sort = off`)
            const plan = await tx.execute(
                sql`explain select pub_date from posts where rss_link = ${w.rssLink} and pub_date is not null order by coalesce(pub_date, '-infinity'::timestamptz) desc offset 999 limit 1`,
            )
            return plan.rows.map((row) => Object.values(row)[0]).join("\n")
        })
        assert.match(text, /posts_rss_link_published_idx/)
        assert.doesNotMatch(text, /Sort/)
    },
)
