/*
 * How long one server needs to check many Sources (#134): fills a disposable
 * database with made-up Sources that are all due, then runs the app's own
 * crawl against made-up sites for a while. No request leaves the computer.
 *
 *   BENCH_DATABASE_URL=postgres://… node --import tsx src/bench/crawlLoad.ts
 *
 * `BENCH_SOURCES` (10,000) Sources: half on one site, as YouTube may be, a
 * quarter on five others, the rest each on their own. An answer takes 100 to
 * 900 ms and one Source in ten has a new Post. `BENCH_SECONDS` (50) ends it.
 *
 * `BENCH_NOTICES=1` (#138): the site with half of them tells us about new
 * Posts. Its Sources then have a lease, are due once a day, and get Notices at
 * `BENCH_NOTICES_PER_MINUTE` (15: about four a day each); the result says how
 * long the slowest of those waited for its check.
 *
 * Never point it at a database you keep: it migrates and inserts Sources.
 */
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { crawlSources } from "../application/sources/crawlSources.js"
import { receiveNotice } from "../application/sources/receiveNotice.js"
import type { FetchedFeed } from "../application/feeds/feedFetcher.js"
import { DatabaseHandle } from "../infrastructure/db/databaseHandle.js"
import { migrateWithLock } from "../infrastructure/db/migrateWithLock.js"
import { poolConfig } from "../infrastructure/db/poolConfig.js"
import { postgresRepositories } from "../infrastructure/db/postgresRepositories.js"
import * as schema from "../infrastructure/db/schema.js"
import { siteOf } from "../domain/sources/site.js"
import { featuresOff } from "../test/support/featuresOff.js"

const url = process.env.BENCH_DATABASE_URL
if (!url) throw new Error("Set BENCH_DATABASE_URL to a disposable database")
const count = Number(process.env.BENCH_SOURCES ?? 10_000)
const seconds = Number(process.env.BENCH_SECONDS ?? 50)
const POSTS = 15
const withNotices = process.env.BENCH_NOTICES === "1"
const noticesPerMinute = Number(process.env.BENCH_NOTICES_PER_MINUTE ?? 15)
const DAY_MS = 24 * 60 * 60 * 1000
const noticed = (index: number) => withNotices && index % 2 === 0

const linkOf = (index: number) => {
    if (index % 2 === 0)
        return `https://www.youtube.com/feeds/videos.xml?channel_id=UC${index}`
    if (index % 4 === 1) return `https://big${index % 5}.example/${index}`
    return `https://blog${index}.example/feed`
}
/** The same for one Source every time, between 0 and 1. */
const chance = (index: number) => ((index * 2_654_435_761) % 2 ** 32) / 2 ** 32

const pool = new Pool({ ...poolConfig, connectionString: url })
const queries = { count: 0, ms: 0 }
const query = pool.query.bind(pool) as (...args: unknown[]) => unknown
Object.assign(pool, {
    async query(...args: unknown[]) {
        const started = performance.now()
        try {
            return await query(...args)
        } finally {
            queries.count += 1
            queries.ms += performance.now() - started
        }
    },
})
const db = drizzle(pool, { schema })
const handle = new DatabaseHandle(db, pool)
const storage = postgresRepositories(handle)

const item = (index: number, name: string) => ({
    id: `${index}-${name}`,
    title: `Post ${name}`,
    link: `${linkOf(index)}#${name}`,
    pubDate: "2026-12-01T10:00:00Z",
    content: "text ".repeat(200),
    contentSnippet: "text ".repeat(20),
    summary: "",
})
const feedOf = (index: number, fresh: boolean): FetchedFeed => ({
    title: `Source ${index}`,
    kind: "posts",
    fetchedAt: new Date(),
    items: [
        ...(fresh ? [item(index, "new")] : []),
        ...Array.from({ length: POSTS }, (_, n) => item(index, String(n))),
    ],
})

async function seed() {
    await migrateWithLock(pool)
    const { rows } = await pool.query("select count(*)::int as n from sources")
    if (rows[0].n > 0) throw new Error("The database is not empty")
    const now = new Date()
    const indexes = Array.from({ length: count }, (_, index) => index)
    const batches = (size: number) =>
        Array.from({ length: Math.ceil(count / size) }, (_, n) =>
            indexes.slice(n * size, (n + 1) * size),
        )
    await db.insert(schema.users).values(
        Array.from({ length: 40 }, (_, n) => ({
            id: `u${n}`,
            email: `u${n}@example.com`,
            createdAt: now,
        })),
    )
    for (const batch of batches(500)) {
        await db.insert(schema.sources).values(
            batch.map((index) => ({
                rssLink: linkOf(index),
                site: siteOf(linkOf(index)),
                lastFetchAt: new Date(0),
                // Not by the same chance as how slowly it answers.
                dueAt: new Date(
                    now.getTime() +
                        chance(index + count) *
                            (noticed(index) ? DAY_MS : -60_000),
                ),
                popular: index % 20 < 1,
            })),
        )
        const leased = batch.filter(noticed)
        if (leased.length > 0)
            await db.insert(schema.noticeLeases).values(
                leased.map((index) => ({
                    rssLink: linkOf(index),
                    address: `address${index}`,
                    secret: "secret",
                    askAt: new Date(now.getTime() + DAY_MS),
                    leaseUntil: new Date(now.getTime() + 5 * DAY_MS),
                })),
            )
        await db.insert(schema.subscriptions).values(
            // One Source in twenty is followed by 30 readers, the others by one.
            batch.flatMap((index) =>
                Array.from({ length: index % 20 < 1 ? 30 : 1 }, (_, n) => ({
                    userId: `u${(index + n) % 40}`,
                    rssLink: linkOf(index),
                    subscribedAt: new Date(0),
                })),
            ),
        )
    }
    for (const batch of batches(100))
        await db.insert(schema.posts).values(
            batch.flatMap((index) =>
                feedOf(index, false).items.map(({ pubDate, ...post }) => ({
                    ...post,
                    rssLink: linkOf(index),
                    pubDate: new Date(pubDate),
                })),
            ),
        )
    await pool.query("analyze")
}

await seed()
const indexOf = new Map(
    Array.from({ length: count }, (_, index) => [linkOf(index), index]),
)
const checked = { all: 0, popular: 0, big: 0 }
const errors: unknown[] = []
const stop = new AbortController()
const began = performance.now()
queries.count = queries.ms = 0
setTimeout(() => stop.abort(), seconds * 1000)
/** When a Notice came for a Source, until its check. */
const waiting = new Map<number, number>()
const noticeWaits: number[] = []
const notices = withNotices
    ? setInterval(() => {
          const index = 2 * Math.floor(Math.random() * (count / 2))
          if (waiting.has(index)) return
          waiting.set(index, performance.now())
          receiveNotice(
              {
                  address: `address${index}`,
                  signature: "",
                  body: new Uint8Array(),
              },
              {
                  ...storage,
                  hub: {
                      topicOf: () => undefined,
                      async ask() {},
                      signed: () => true,
                  },
              },
              new Date(),
          ).catch((error: unknown) => errors.push(error))
      }, 60_000 / noticesPerMinute)
    : undefined
await crawlSources(
    {
        ...featuresOff,
        ...storage,
        transaction: (work) => handle.transaction(work),
        feeds: {
            async fetch(rssLink) {
                const index = indexOf.get(rssLink)!
                const noticedAt = waiting.get(index)
                if (noticedAt !== undefined) {
                    noticeWaits.push(performance.now() - noticedAt)
                    waiting.delete(index)
                }
                await new Promise((done) =>
                    setTimeout(done, 100 + 800 * chance(index)),
                )
                checked.all += 1
                if (index % 20 < 1) checked.popular += 1
                if (index % 2 === 0) checked.big += 1
                return feedOf(index, index % 10 === 3)
            },
        },
    },
    { signal: stop.signal, onFeedError: (_link, error) => errors.push(error) },
)
clearInterval(notices)
const minutes = (performance.now() - began) / 60_000
const started = performance.now()
for (let run = 0; run < 20; run += 1)
    await storage.sources.listDue(new Date(), {
        limit: 200,
        perSite: 10,
    })
console.log({
    sources: count,
    seconds: Math.round(minutes * 60),
    checksPerMinute: Math.round(checked.all / minutes),
    onTheBiggestSite: Math.round(checked.big / minutes),
    // Calculated from the pace: how long the last Source waits when all are due.
    longestDelayHours: Number(
        (
            Math.max(
                count / (checked.all / minutes),
                // Told of new Posts, it is not checked as fast as it can be.
                withNotices ? 0 : count / 2 / (checked.big / minutes),
            ) / 60
        ).toFixed(1),
    ),
    ...(withNotices
        ? {
              noticesChecked: noticeWaits.length,
              noticesWaiting: waiting.size,
              longestNoticeWaitSeconds: Number(
                  (
                      Math.max(
                          0,
                          ...noticeWaits,
                          ...[...waiting.values()].map(
                              (at) => performance.now() - at,
                          ),
                      ) / 1000
                  ).toFixed(1),
              ),
          }
        : {}),
    popularChecked: checked.popular,
    errors: errors.length,
    poolQueries: queries.count,
    findDueMs: Math.round((performance.now() - started) / 20),
    cpuPercent: Math.round(
        ((process.cpuUsage().user + process.cpuUsage().system) /
            1000 /
            performance.now()) *
            100,
    ),
})
if (errors[0]) console.log(errors[0])
await pool.end()
