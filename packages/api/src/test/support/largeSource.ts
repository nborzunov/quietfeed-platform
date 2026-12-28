import { sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { DatabaseHandle } from "../../infrastructure/db/databaseHandle.js"
import { postgresRepositories } from "../../infrastructure/db/postgresRepositories.js"
import * as schema from "../../infrastructure/db/schema.js"
import type { JobRuntime } from "../../infrastructure/queue/jobRuntime.js"
import type { TestStorage } from "./testStorage.js"

/** More Posts than any path may read, send or queue at once. */
export const LARGE_SOURCE_POSTS = 20_000

export const largeSourcePostId = (index: number) =>
    `p${String(index).padStart(6, "0")}`
export const largeSourceImage = (index: number) =>
    `https://images.example/${largeSourcePostId(index)}.jpg`

/**
 * Stores `LARGE_SOURCE_POSTS` Posts of a stored Source in one statement: Post
 * 1 is an hour older than `newest`, Post 2 two hours, and so on.
 */
export async function seedLargeSource(
    { db }: Pick<TestStorage, "db">,
    rssLink: string,
    options: {
        newest: Date
        /** `mixed`: ten Posts share each hour, and every seventh is undated. */
        dates?: "hourly" | "mixed" | "none" | "same"
        /** Loaded by the Older Posts load, not found by polling. */
        older?: boolean
    },
) {
    const newest = sql`${options.newest.toISOString()}::timestamptz`
    const publishedAt = {
        hourly: sql`${newest} - make_interval(hours => n)`,
        mixed: sql`case when n % 7 > 0 then ${newest} - make_interval(hours => n / 10) end`,
        none: sql`null::timestamptz`,
        same: newest,
    }[options.dates ?? "hourly"]
    await db.execute(sql`
        insert into posts (id, rss_link, title, link, pub_date, content,
                           content_snippet, summary, image_url, discovered_at)
        select id, ${rssLink}, id, 'https://example.com/' || id, ${publishedAt},
               '', '', '', 'https://images.example/' || id || '.jpg',
               ${options.older ? sql`null::timestamptz` : newest}
        from (
            select n, 'p' || lpad(n::text, 6, '0') as id
            from generate_series(1, ${LARGE_SOURCE_POSTS}::int) n
        ) numbered
    `)
    await db.execute(sql`analyze posts`)
}

/** The same storage, noting how many parameters each statement binds. */
export function countingParameters(storage: TestStorage) {
    const pool = storage.db.$client
    const statements: number[] = []
    const handle = new DatabaseHandle(
        drizzle(pool, {
            schema,
            logger: {
                logQuery: (_query, params) => statements.push(params.length),
            },
        }),
        pool,
    )
    return {
        ...storage,
        ...postgresRepositories(handle),
        transaction: <T>(work: () => Promise<T>) => handle.transaction(work),
        /** Parameters of the statement that bound the most. */
        mostParameters: () => Math.max(0, ...statements),
    }
}

/** How many `posts` rows `work` makes PostgreSQL read, whatever its plan. */
export async function postRowsRead<T>(
    { db }: Pick<TestStorage, "db">,
    work: (handle: DatabaseHandle) => Promise<T>,
): Promise<{ result: T; rows: number }> {
    return db.transaction(async (tx) => {
        const read = async () => {
            const { rows } = await tx.execute<{ rows: string }>(sql`
                select seq_tup_read + coalesce(idx_tup_fetch, 0) as rows
                from pg_stat_xact_user_tables where relname = 'posts'
            `)
            return Number(rows[0]!.rows)
        }
        const before = await read()
        const result = await work({ current: tx } as unknown as DatabaseHandle)
        return { result, rows: (await read()) - before }
    })
}

/** The same job queues, noting how many jobs were being added at one time. */
export function countingAdds(runtime: JobRuntime) {
    let adding = 0
    let most = 0
    const jobs = new Proxy(runtime, {
        get(target, key) {
            const value: unknown = Reflect.get(target, key, target)
            if (typeof value !== "function") return value
            if (key !== "enqueue") return value.bind(target)
            return async (...args: unknown[]) => {
                most = Math.max(most, ++adding)
                try {
                    return await Reflect.apply(value, target, args)
                } finally {
                    adding--
                }
            }
        },
    })
    return { jobs, mostAtOnce: () => most }
}
