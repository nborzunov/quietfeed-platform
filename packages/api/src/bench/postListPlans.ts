/*
 * Speed evidence for Post lists (#50): seeds `postListSeed.sql` into a
 * disposable database, then for New posts, a Subscription, a Topic and
 * Favorites times the repository's page and count queries on the first page
 * and a deep page, and prints EXPLAIN (ANALYZE, BUFFERS) of the exact SQL the
 * repository sent. Markdown goes to stdout.
 *
 *   BENCH_DATABASE_URL=postgres://… node --import tsx src/bench/postListPlans.ts
 *
 * `BENCH_ONLY=Topic` reports only the lists whose name contains it.
 *
 * Never point it at a database you keep: it migrates and inserts fixed ids.
 */
import { readFile } from "node:fs/promises"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import {
    POST_PAGE_SIZE,
    postList,
    type PostList,
} from "../domain/posts/postList.js"
import { DatabaseHandle } from "../infrastructure/db/databaseHandle.js"
import { migrateWithLock } from "../infrastructure/db/migrateWithLock.js"
import * as schema from "../infrastructure/db/schema.js"
import { PostgresUserPostRepository } from "../infrastructure/userPosts/postgresUserPostRepository.js"

const url = process.env.BENCH_DATABASE_URL
if (!url) throw new Error("Set BENCH_DATABASE_URL to a disposable database")

const userId = "bench-reader"
/** How many pages the deep page is past the first. */
const DEPTH = 20
const RUNS = 15

type Captured = { query: string; params: unknown[] }

const pool = new Pool({ connectionString: url })
let captured: Captured[] = []
const db = drizzle(pool, {
    schema,
    logger: { logQuery: (query, params) => captured.push({ query, params }) },
})
const repository = new PostgresUserPostRepository(new DatabaseHandle(db, pool))

async function seed() {
    await migrateWithLock(pool)
    const { rows } = await pool.query(
        `select count(*)::int as count from users where id = $1`,
        [userId],
    )
    if (rows[0].count > 0) return
    const started = performance.now()
    await pool.query(
        await readFile(new URL("./postListSeed.sql", import.meta.url), "utf8"),
    )
    console.error(`seeded in ${Math.round(performance.now() - started)} ms`)
}

/** Median and 95th percentile of `RUNS` timed calls, after two warm-ups. */
async function time(work: () => Promise<unknown>) {
    await work()
    await work()
    const samples: number[] = []
    for (let run = 0; run < RUNS; run++) {
        const started = performance.now()
        await work()
        samples.push(performance.now() - started)
    }
    samples.sort((left, right) => left - right)
    const at = (share: number) =>
        samples[
            Math.min(samples.length - 1, Math.floor(share * samples.length))
        ]!
    return { median: at(0.5), p95: at(0.95) }
}

/** The single statement `work` sends. */
async function statementOf(work: () => Promise<unknown>): Promise<Captured> {
    captured = []
    await work()
    if (captured.length !== 1)
        throw new Error(`expected one statement, got ${captured.length}`)
    return captured[0]!
}

async function explain({ query, params }: Captured): Promise<string> {
    const { rows } = await pool.query(
        `explain (analyze, buffers, costs off) ${query}`,
        params,
    )
    return rows.map((row) => row["QUERY PLAN"]).join("\n")
}

/** The cursor of the page `DEPTH` pages past the first, or of the last page. */
async function deepCursor(list: PostList) {
    let cursor: string | undefined
    let page = 0
    for (; page < DEPTH; page++) {
        const next = (
            await repository.listPage(list, { cursor, limit: POST_PAGE_SIZE })
        ).nextCursor
        if (!next) break
        cursor = next
    }
    return { cursor, page: page + 1 }
}

const ms = (value: number) => `${value.toFixed(1)} ms`
const only = process.env.BENCH_ONLY

async function report(name: string, list: PostList) {
    if (only && !name.includes(only)) return
    const total = await repository.countList(list)
    console.log(`## ${name}\n`)
    console.log(
        `${total} Posts in the list. Times are the median and 95th percentile of ${RUNS} runs of the repository call, including the round trip.\n`,
    )
    const count = () => repository.countList(list)
    const countTime = await time(count)
    console.log(
        `- Count (first page only): ${ms(countTime.median)} median, ${ms(countTime.p95)} p95`,
    )
    const deep = await deepCursor(list)
    const pages = [
        { label: "First page", cursor: undefined as string | undefined },
        ...(deep.cursor
            ? [{ label: `Deep page (page ${deep.page})`, cursor: deep.cursor }]
            : []),
    ]
    const plans: string[] = []
    for (const { label, cursor } of pages) {
        const page = () =>
            repository.listPage(list, { cursor, limit: POST_PAGE_SIZE })
        const timing = await time(page)
        const rows = (await page()).items.length
        console.log(
            `- ${label}: ${rows} rows, ${ms(timing.median)} median, ${ms(timing.p95)} p95`,
        )
        plans.push(
            `### ${name}: ${label}\n\n\`\`\`\n${await explain(await statementOf(page))}\n\`\`\`\n`,
        )
    }
    plans.push(
        `### ${name}: count\n\n\`\`\`\n${await explain(await statementOf(count))}\n\`\`\`\n`,
    )
    console.log(`\n${plans.join("\n")}`)
}

async function main() {
    await seed()
    const { rows } = await pool.query<{ rss_link: string }>(
        `select rss_link from subscriptions where user_id = $1 and topic_id = 'bench-topic'`,
        [userId],
    )
    const topicLinks = rows.map((row) => row.rss_link)
    const sizes = await pool.query(
        `select (select count(*) from posts) as posts,
                (select count(*) from user_posts) as user_posts,
                (select count(*) from subscriptions) as subscriptions,
                (select count(*) from users) as users,
                (select count(*) from user_posts where user_id = $1) as reader_rows,
                version() as version`,
        [userId],
    )
    const size = sizes.rows[0]
    console.log(`# Post list plans (#50)\n`)
    console.log(
        `${size.version}. ${size.users} users, ${size.subscriptions} Subscriptions, ${size.posts} Posts, ${size.user_posts} per-user rows (${size.reader_rows} of them the measured reader's). Seed: \`packages/api/src/bench/postListSeed.sql\`.\n`,
    )
    await report("New posts", postList({ userId, scope: { list: "new" } }))
    await report(
        "A Subscription (1,000 Posts)",
        postList({
            userId,
            scope: {
                list: "subscription",
                rssLink: "https://bench.example/s1.xml",
            },
        }),
    )
    await report(
        "A Subscription, Unread filter",
        postList({
            userId,
            scope: {
                list: "subscription",
                rssLink: "https://bench.example/s1.xml",
            },
            filters: { unreadOnly: true },
        }),
    )
    // Owner, 2026-12-08 (#57): a Topic shows read Posts too; the Unread filter hides them.
    const topic = {
        list: "topic",
        topicId: "bench-topic",
        rssLinks: topicLinks,
    } as const
    await report(
        `A Topic (${topicLinks.length} Subscriptions)`,
        postList({ userId, scope: topic }),
    )
    await report(
        "A Topic, Unread filter",
        postList({ userId, scope: topic, filters: { unreadOnly: true } }),
    )
    await report("Favorites", postList({ userId, scope: { list: "favorite" } }))
    await report("Later", postList({ userId, scope: { list: "later" } }))
    await report(
        "Later, Length and Progress filters",
        postList({
            userId,
            scope: { list: "later" },
            filters: { length: "short", progress: "not-started" },
        }),
    )
}

try {
    await main()
} finally {
    await pool.end()
}
