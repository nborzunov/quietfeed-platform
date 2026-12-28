import assert from "node:assert/strict"
import { test } from "node:test"
import { sql } from "drizzle-orm"
import { newestFirst, Post, PREVIEW_POSTS } from "../../domain/posts/post.js"
import { siteOf } from "../../domain/sources/site.js"
import { Source } from "../../domain/sources/source.js"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import {
    bullmqImageArchiveQueue,
    type ArchiveJobData,
} from "../../infrastructure/images/imageJobs.js"
import { PostgresPostRepository } from "../../infrastructure/posts/postgresPostRepository.js"
import type { JobRuntime } from "../../infrastructure/queue/jobRuntime.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { fetchedItems } from "../../test/support/fetchedItems.js"
import {
    countingParameters,
    LARGE_SOURCE_POSTS,
    largeSourceImage,
    largeSourcePostId,
    postRowsRead,
    seedLargeSource,
} from "../../test/support/largeSource.js"
import { quietLog } from "../../test/support/testQueues.js"
import {
    replacing,
    testStorage,
    type StoredState,
} from "../../test/support/testStorage.js"
import { testUser } from "../../test/support/testUser.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import { previewFeed } from "../feeds/previewFeed.js"
import { requestImageArchive } from "../images/requestImageArchive.js"
import {
    loadOlderPostsPage,
    nextPageJob,
    type OlderPostsDeps,
    type OlderPostsPageJob,
} from "./olderPosts.js"
import { refreshPostsAndSource } from "./refreshSource.js"

/*
 * A Source can hold its whole history (#77). No path may read, send or queue
 * all of it at once (#83).
 */

const rssLink = "https://example.com/feed"
const now = new Date("2026-12-10T12:00:00Z")
const HOUR = 3_600_000
/** Far below PostgreSQL's 65,535. */
const PARAMETERS_AT_MOST = 40_000

const post = (index: number, fields: Partial<Post> = {}) =>
    new Post({
        id: largeSourcePostId(index),
        rssLink,
        title: largeSourcePostId(index),
        link: `https://example.com/${largeSourcePostId(index)}`,
        publishedAt: new Date(now.getTime() - index * HOUR),
        content: "",
        contentSnippet: "",
        summary: "",
        imageUrl: largeSourceImage(index),
        ...fields,
    })

const manyPosts = (count: number, fields: Partial<Post> = {}) =>
    Array.from({ length: count }, (_, index) => post(index + 1, fields))

async function largeSource(
    options: Partial<Parameters<typeof seedLargeSource>[2]> = {},
    state: StoredState = {},
) {
    const storage = await testStorage({
        sources: [new Source({ rssLink, title: "Large", lastFetchAt: now })],
        ...state,
    })
    await seedLargeSource(storage, rssLink, { newest: now, ...options })
    return storage
}

for (const dates of ["hourly", "mixed", "none", "same"] as const)
    test(`the newest Posts of a large Source are read without the rest (dates: ${dates})`, async () => {
        const storage = await largeSource({ dates })
        const all = await storage.posts.listByLink(rssLink)
        assert.equal(all.length, LARGE_SOURCE_POSTS)

        for (const limit of [1, 10, 25]) {
            const { result, rows } = await postRowsRead(storage, (handle) =>
                new PostgresPostRepository(handle).listNewest(rssLink, limit),
            )
            assert.deepEqual(result, newestFirst(all).slice(0, limit))
            assert.ok(rows <= limit * 5, `${rows} rows read for ${limit}`)
        }
    })

test("a Source with fewer Posts than asked for lists all of them, undated last", async () => {
    const storage = await testStorage({
        sources: [new Source({ rssLink, lastFetchAt: now })],
        posts: [
            post(3, { publishedAt: undefined }),
            post(2),
            post(4, { publishedAt: undefined }),
            post(1),
        ],
    })
    assert.deepEqual(
        (await storage.posts.listNewest(rssLink, 10)).map(({ id }) => id),
        [1, 2, 3, 4].map(largeSourcePostId),
    )
})

test("a refresh that takes nothing new, and the preview, read only the newest Posts of a large Source", async () => {
    const unchanged: FeedFetcher = {
        fetch: () => assert.fail("asked for the whole feed"),
        fetchIfChanged: async () => undefined,
    }
    const newest = Array.from({ length: PREVIEW_POSTS }, (_, index) =>
        largeSourcePostId(index + 1),
    )
    const answered = new Source({
        rssLink,
        title: "Large",
        lastFetchAt: now,
        refreshState: {
            lastAnswer: {
                fingerprint: "",
                readAt: now.getTime(),
                validators: [{ url: rssLink, etag: '"1"' }],
            },
        },
    })
    const storage = await largeSource({}, { sources: [answered] })
    const deps = {
        ...featuresOff,
        ...storage,
        feeds: unchanged,
        posts: replacing(storage.posts, {
            listByLink: () => assert.fail("read every Post"),
        }),
        sourceLinks: { resolve: async (link: string) => link },
    }
    const ids = (posts: { id: string }[]) => posts.map(({ id }) => id)

    const preview = await previewFeed(
        { userId: "user", rawRssLink: rssLink, now },
        deps,
    )
    assert.deepEqual(
        preview.posts.map(({ postId }) => postId),
        newest,
    )

    const later = new Date(now.getTime() + HOUR)
    const notModified = await refreshPostsAndSource(
        rssLink,
        deps,
        "manual",
        later,
    )
    assert.equal(notModified.refreshed, true)
    assert.deepEqual(ids(notModified.posts), newest)

    // Within the cooldown, like a refresh that joined another run.
    const joined = await refreshPostsAndSource(rssLink, deps, "manual", later)
    assert.deepEqual(ids(joined.posts), newest)

    const muchLater = new Date(now.getTime() + 2 * HOUR)
    await storage.siteWaits.hold(
        siteOf(rssLink),
        new Date(now.getTime() + 3 * HOUR),
    )
    const held = await refreshPostsAndSource(rssLink, deps, "manual", muchLater)
    assert.ok(held.source?.refresh.waiting(muchLater))
    assert.deepEqual(ids(held.posts), newest)
})

test("the preview of a feed just read has as many Posts as a stored one", async () => {
    const storage = await testStorage()
    const preview = await previewFeed(
        { userId: "user", rawRssLink: rssLink, now },
        {
            ...featuresOff,
            ...storage,
            sourceLinks: { resolve: async (link: string) => link },
            feeds: {
                fetch: async () => ({
                    title: "Large",
                    fetchedAt: now,
                    items: fetchedItems(manyPosts(PREVIEW_POSTS + 5)),
                }),
            },
        },
    )
    assert.deepEqual(
        preview.posts.map(({ postId }) => postId),
        manyPosts(PREVIEW_POSTS).map(({ id }) => id),
    )
})

test("lookups by id take more ids than one statement can bind", async () => {
    const storage = countingParameters(await largeSource())
    const ids = Array.from({ length: 70_000 }, (_, index) =>
        largeSourcePostId(index + 1),
    )
    assert.equal(
        (await storage.posts.storedIds(rssLink, ids)).size,
        LARGE_SOURCE_POSTS,
    )
    assert.equal(
        (await storage.posts.existingIds(ids)).size,
        LARGE_SOURCE_POSTS,
    )
    assert.equal(
        (await storage.posts.listByIds(ids)).length,
        LARGE_SOURCE_POSTS,
    )
    assert.ok(storage.mostParameters() <= 1_000)
})

test("a poll that withholds every picture of a large Source clears them in batches", async () => {
    const storage = countingParameters(await largeSource())
    await storage.posts.saveAll(
        manyPosts(LARGE_SOURCE_POSTS, {
            imageUrl: undefined,
            imageWithheld: true,
        }),
    )
    const { rows } = await storage.db.execute<{ count: number }>(
        sql`select count(*)::int as count from posts where image_url is not null`,
    )
    assert.equal(rows[0]!.count, 0)
    assert.ok(storage.mostParameters() <= 10_000)
})

/** Runs a load's pages one after another, without a queue. */
async function runLoad(
    storage: Awaited<ReturnType<typeof testStorage>>,
    history: SourceHistory,
    provider: Post[],
    images: OlderPostsDeps["images"],
) {
    const PAGE = 1_000
    let waiting: OlderPostsPageJob | undefined = nextPageJob(history)
    const deps: OlderPostsDeps = {
        ...featuresOff,
        ...storage,
        histories: storage.sourceHistories,
        readers: {
            readerFor: () => ({
                async readPage(_rssLink, cursor) {
                    const start = Number(cursor ?? 0)
                    const end = start + PAGE
                    return {
                        items: fetchedItems(provider.slice(start, end)),
                        ...(end < provider.length ? { next: `${end}` } : {}),
                    }
                },
            }),
        },
        queue: {
            async enqueuePage(job) {
                waiting = job
            },
            pageFailed: async () => false,
            hurryPage: async () => {},
        },
        images,
        log: quietLog,
        now: () => now,
    }
    while (waiting) {
        const job: OlderPostsPageJob = waiting
        waiting = undefined
        await loadOlderPostsPage(job, deps)
    }
}

test("a finished load of a large Source queues its thumbnails a few at a time", async () => {
    const storage = await largeSource({ older: true })
    const queued = new Set<string>()
    let adding = 0
    let mostAdding = 0
    const queue = bullmqImageArchiveQueue({
        async enqueue(_name: string, { originUrl }: ArchiveJobData) {
            mostAdding = Math.max(mostAdding, ++adding)
            await new Promise(setImmediate)
            adding--
            queued.add(originUrl)
        },
    } as unknown as JobRuntime)
    const deps = {
        imageAssets: storage.imageAssets,
        queue,
        now: () => now,
    }
    const requests: number[] = []
    const history = SourceHistory.start(rssLink, now)
    await storage.sourceHistories.start(history)
    // The last page: the rest is stored.
    await runLoad(storage, history, [post(1)], {
        async request(urls, options) {
            requests.push(urls.length)
            await requestImageArchive(urls, deps, options)
        },
    })
    assert.equal(queued.size, LARGE_SOURCE_POSTS)
    assert.ok(Math.max(...requests) <= 500)
    assert.ok(mostAdding <= 100, `${mostAdding} at once`)

    // However many one caller asks for: a poll asks for all its new images.
    queued.clear()
    mostAdding = 0
    await queue.enqueue(
        Array.from({ length: LARGE_SOURCE_POSTS }, (_, index) =>
            largeSourceImage(index + 1),
        ),
    )
    assert.equal(queued.size, LARGE_SOURCE_POSTS)
    assert.ok(mostAdding <= 100, `${mostAdding} at once`)
})

test("a load that starts again from the newest page writes and archives only what it had not loaded", async () => {
    const storage = await largeSource({ older: true })
    await storage.db.execute(sql`
        insert into image_assets (origin_url_hash, origin_url, content_hash, variants, status)
        select encode(sha256(convert_to(image_url, 'UTF8')), 'hex'), image_url,
               'hash', '{"160": "key"}', case when id = ${largeSourcePostId(1)} then 'failed' else 'ready' end
        from posts
    `)
    const writes = async () =>
        (
            await storage.db.execute(sql`
                select id, xmin::text, ctid::text from posts
                where id <= ${largeSourcePostId(LARGE_SOURCE_POSTS)} order by id
            `)
        ).rows
    const before = await writes()
    const history = SourceHistory.start(rssLink, now)
        .takePage(manyPosts(1), "unreadable", now)
        .history.failFromStart("cursor unreadable", now)
    await storage.sourceHistories.start(history)

    const unloaded = 500
    const requested: string[] = []
    await runLoad(storage, history, manyPosts(LARGE_SOURCE_POSTS + unloaded), {
        async request(urls) {
            requested.push(...urls)
        },
    })

    const loaded = await storage.sourceHistories.find(rssLink)
    assert.equal(loaded?.state, "complete")
    assert.equal(loaded?.loaded, LARGE_SOURCE_POSTS + unloaded)
    // Polling stored newer Posts too, so only reading on finds the rest.
    const newIds = Array.from(
        { length: unloaded },
        (_, index) => LARGE_SOURCE_POSTS + index + 1,
    )
    assert.equal(
        (await storage.posts.storedIds(rssLink, newIds.map(largeSourcePostId)))
            .size,
        unloaded,
    )
    assert.deepEqual(await writes(), before)
    assert.deepEqual(requested, newIds.map(largeSourceImage))
})

// Last, because emptying the database after it is slow.
test("a poll of a large feed binds few parameters per statement, however many Posts and subscribers", async () => {
    const readers = ["ada", "grace", "joan", "mary"]
    const storage = countingParameters(
        await testStorage({
            sources: [new Source({ rssLink, lastFetchAt: new Date(0) })],
            users: readers.map((id) => testUser(id)),
            subscriptions: readers.map(
                (userId) => new Subscription({ userId, rssLink }),
            ),
        }),
    )
    const { posts } = await refreshPostsAndSource(
        rssLink,
        {
            ...featuresOff,
            ...storage,
            feeds: {
                fetch: async () => ({
                    title: "Large",
                    fetchedAt: now,
                    items: fetchedItems(manyPosts(LARGE_SOURCE_POSTS)),
                }),
            },
        },
        "manual",
        now,
    )
    assert.equal(posts.length, LARGE_SOURCE_POSTS)
    const { rows } = await storage.db.execute<{ count: number }>(
        sql`select count(*)::int as count from user_posts`,
    )
    assert.equal(rows[0]!.count, readers.length * LARGE_SOURCE_POSTS)
    assert.ok(storage.mostParameters() <= PARAMETERS_AT_MOST)
})
