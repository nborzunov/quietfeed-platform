import { randomUUID } from "node:crypto"
import { test } from "node:test"
import assert from "node:assert/strict"
import { Pool } from "pg"
import { drizzle } from "drizzle-orm/node-postgres"
import * as schema from "../../infrastructure/db/schema.js"
import { DatabaseHandle } from "../../infrastructure/db/databaseHandle.js"
import { PostgresSourceHistoryRepository } from "../../infrastructure/sources/postgresSourceHistoryRepository.js"
import { PostgresSourceRepository } from "../../infrastructure/sources/postgresSourceRepository.js"
import { PostgresPostRepository } from "../../infrastructure/posts/postgresPostRepository.js"
import { PostgresSubscriptionRepository } from "../../infrastructure/subscriptions/postgresSubscriptionRepository.js"
import { PostgresUserPostRepository } from "../../infrastructure/userPosts/postgresUserPostRepository.js"
import { migrateWithLock } from "../../infrastructure/db/migrateWithLock.js"
import { refreshSource, refreshPostsAndSource } from "./refreshSource.js"
import { Source } from "../../domain/sources/source.js"
import { featuresOff } from "../../test/support/featuresOff.js"

if (
    process.env.REQUIRE_DATABASE_TESTS === "1" &&
    !process.env.TEST_DATABASE_URL
) {
    throw new Error("TEST_DATABASE_URL is required for PostgreSQL verification")
}

test(
    "PostgreSQL commits attempt before provider I/O and coalesces independent service instances",
    { skip: !process.env.TEST_DATABASE_URL },
    async () => {
        const pool = new Pool({
            connectionString: process.env.TEST_DATABASE_URL,
        })
        try {
            const db = drizzle(pool, { schema })
            await migrateWithLock(pool)
            const repositories = () => {
                const handle = new DatabaseHandle(db, pool)
                return {
                    ...featuresOff,
                    sources: new PostgresSourceRepository(handle),
                    sourceHistories: new PostgresSourceHistoryRepository(
                        handle,
                    ),
                    posts: new PostgresPostRepository(handle),
                    subscriptions: new PostgresSubscriptionRepository(handle),
                    userPosts: new PostgresUserPostRepository(handle),
                    transaction: handle.transaction.bind(handle),
                }
            }
            const first = repositories(),
                second = repositories()
            const link = `https://example.com/persistence-test/${randomUUID()}`
            const now = new Date()
            let calls = 0
            let started!: () => void, release!: () => void
            const fetching = new Promise<void>((resolve) => {
                started = resolve
            })
            const gate = new Promise<void>((resolve) => {
                release = resolve
            })
            const feeds = {
                fetch: async () => {
                    calls++
                    started()
                    await gate
                    return { title: "Durable", fetchedAt: now, items: [] }
                },
            }
            const pending = refreshSource(
                link,
                { ...first, feeds },
                "manual",
                now,
            )
            await fetching
            assert.equal(
                (await second.sources.findByLink(link))?.refresh.state.manualAt,
                +now,
            )
            const overlapping = refreshPostsAndSource(
                link,
                { ...second, feeds },
                "manual",
                now,
            )
            release()
            const [, overlap] = await Promise.all([pending, overlapping])
            assert.equal(overlap.source?.lastFetchAt.getTime(), +now)
            assert.equal(overlap.source?.refresh.state.manualAt, +now)
            assert.equal(calls, 1)
            const skipped = await refreshPostsAndSource(
                link,
                { ...repositories(), feeds },
                "manual",
                new Date(+now + 299999),
            )
            assert.deepEqual(skipped.source, overlap.source)
            assert.equal(calls, 1)
            const autoLink = `${link}/automatic`
            let autoStarted!: () => void, autoFinish!: () => void
            const autoGate = new Promise<void>((resolve) => {
                autoFinish = resolve
            })
            const autoFetching = new Promise<void>((resolve) => {
                autoStarted = resolve
            })
            let autoCalls = 0
            const autoFeeds = {
                fetch: async () => {
                    autoCalls++
                    autoStarted()
                    await autoGate
                    return { title: "Automatic", fetchedAt: now, items: [] }
                },
            }
            // The scheduled crawl only refreshes stored Sources.
            await first.sources.save(
                new Source({ rssLink: autoLink, lastFetchAt: new Date(0) }),
            )
            const auto = refreshSource(
                autoLink,
                { ...first, feeds: autoFeeds },
                "automatic",
                now,
            )
            await autoFetching
            const manual = refreshSource(
                autoLink,
                { ...second, feeds: autoFeeds },
                "manual",
                new Date(+now + 1),
            )
            autoFinish()
            await Promise.all([auto, manual])
            assert.equal(autoCalls, 1)
        } finally {
            await pool.end()
        }
    },
)
