import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Pool } from "pg"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import { migrateWithLock } from "./migrateWithLock.js"
import { migrationsFolder } from "./migrationsFolder.js"
import * as schema from "./schema.js"

const { skip, connect } = postgresTestDatabase()
const at = new Date("2026-11-20T12:00:00.000Z")

/** Publication texts stored before 0011, and the timestamp each one becomes. */
const storedPubDates: [string, string | null][] = [
    ["Tue, 10 Jun 2003 04:00:00 GMT", "2003-06-10T04:00:00.000Z"],
    ["Mon, 9 Sep 2024 14:00:00 +0200", "2024-09-09T12:00:00.000Z"],
    ["Mon, 09 Sep 2024 14:00:00 -0700", "2024-09-09T21:00:00.000Z"],
    ["Sat, 01 Jun 2024 10:00:00 EDT", "2024-06-01T14:00:00.000Z"],
    ["Sat, 01 Jun 2024 10:00:00 PST", "2024-06-01T18:00:00.000Z"],
    ["Sat, 01 Jun 2024 10:00:00 UT", "2024-06-01T10:00:00.000Z"],
    ["Sat, 01 Jun 2024 10:00:00 Z", "2024-06-01T10:00:00.000Z"],
    ["Sat, 1 Jun 24 10:00:00 GMT", "2024-06-01T10:00:00.000Z"],
    ["Sat, 01 Jun 2024 10:00:00 +0000 (UTC)", "2024-06-01T10:00:00.000Z"],
    ["Saturday, 01-Jun-24 10:00:00 GMT", "2024-06-01T10:00:00.000Z"],
    ["01 Jun 2024 10:00 EDT", "2024-06-01T14:00:00.000Z"],
    // YouTube `isoDate` and Spotify release dates.
    ["2024-06-01T10:00:00Z", "2024-06-01T10:00:00.000Z"],
    ["2024-06-01T10:00:00.123+02:00", "2024-06-01T08:00:00.123Z"],
    ["2024-06-01T10:00:00+0530", "2024-06-01T04:30:00.000Z"],
    ["2024-06-01", "2024-06-01T00:00:00.000Z"],
    ["2024-06-01T10:00:00", "2024-06-01T10:00:00.000Z"],
    ["  2024-06-01 10:00:00 UTC  ", "2024-06-01T10:00:00.000Z"],
    ["June 1, 2024", "2024-06-01T00:00:00.000Z"],
    ["06/01/2024", "2024-06-01T00:00:00.000Z"],
    // Missing or unreadable dates: no publication date.
    ["", null],
    ["   ", null],
    ["not a date", null],
    ["Thu, 31 Feb 2024 10:00:00 GMT", null],
]

/** Runs `work` on a scratch database migrated up to (not including) `tag`. */
async function withDatabaseBefore(
    tag: string,
    work: (pool: Pool, migrateRest: () => Promise<void>) => Promise<void>,
) {
    const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
    const name = `rf_migration_${randomUUID().replaceAll("-", "")}`
    const folder = await mkdtemp(join(tmpdir(), "migrations-"))
    try {
        await admin.query(`create database ${name}`)
        const url = new URL(process.env.TEST_DATABASE_URL!)
        url.pathname = `/${name}`
        const pool = new Pool({ connectionString: url.toString() })
        try {
            await cp(migrationsFolder(), folder, { recursive: true })
            const journalPath = join(folder, "meta/_journal.json")
            const journal = JSON.parse(await readFile(journalPath, "utf8"))
            const entries = journal.entries as { tag: string }[]
            const index = entries.findIndex((entry) => entry.tag === tag)
            assert.ok(index > 0, `${tag} is in the journal`)
            await writeFile(
                journalPath,
                JSON.stringify({
                    ...journal,
                    entries: entries.slice(0, index),
                }),
            )
            await migrate(drizzle(pool, { schema }), {
                migrationsFolder: folder,
            })
            await work(pool, () => migrateWithLock(pool))
        } finally {
            await pool.end()
        }
    } finally {
        await admin.query(`drop database if exists ${name}`)
        await admin.end()
        await rm(folder, { recursive: true, force: true })
    }
}

test(
    "migration 0011 turns every stored publication text into a timestamp and adds the reader flow columns",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0011_reader_flow",
            async (pool, migrateRest) => {
                await pool.query(
                    `insert into users (id, email, created_at) values ('old', 'old@example.com', now())`,
                )
                await pool.query(
                    `insert into sources (rss_link, last_fetch_at) values ('https://example.com/old.xml', now())`,
                )
                for (const [index, [pubDate]] of storedPubDates.entries())
                    await pool.query(
                        `insert into posts (id, rss_link, title, link, pub_date, content, content_snippet, summary)
                     values ($1, 'https://example.com/old.xml', 't', 'l', $2, 'c', 's', 's')`,
                        [`post-${String(index).padStart(2, "0")}`, pubDate],
                    )
                await pool.query(
                    `insert into subscriptions (user_id, rss_link) values ('old', 'https://example.com/old.xml')`,
                )
                await pool.query(
                    `insert into user_posts (user_id, post_id, rss_link, read_state) values ('old', 'post-00', 'https://example.com/old.xml', 'unread')`,
                )

                await migrateRest()

                const posts = await pool.query<{
                    id: string
                    pub_date: Date | null
                }>(`select id, pub_date from posts order by id`)
                assert.deepEqual(
                    posts.rows.map(
                        (row) => row.pub_date?.toISOString() ?? null,
                    ),
                    storedPubDates.map(([, expected]) => expected),
                )
                const column = await pool.query(
                    `select data_type, is_nullable from information_schema.columns
                 where table_name = 'posts' and column_name = 'pub_date'`,
                )
                assert.deepEqual(column.rows[0], {
                    data_type: "timestamp with time zone",
                    is_nullable: "YES",
                })
                const helper = await pool.query(
                    `select 1 from pg_proc where proname = 'reader_flow_parse_pub_date'`,
                )
                assert.equal(
                    helper.rowCount,
                    0,
                    "the backfill helper is dropped",
                )

                assert.deepEqual(
                    (await pool.query(`select shortcuts from users`)).rows[0],
                    { shortcuts: {} },
                )
                assert.deepEqual(
                    (
                        await pool.query(
                            `select topic_id, position from subscriptions`,
                        )
                    ).rows[0],
                    { topic_id: null, position: 0 },
                )
                assert.deepEqual(
                    (
                        await pool.query(
                            `select playback_position, playback_duration, playback_updated_at from user_posts`,
                        )
                    ).rows[0],
                    {
                        playback_position: null,
                        playback_duration: null,
                        playback_updated_at: null,
                    },
                )
            },
        )
    },
)

async function violation(work: Promise<unknown>): Promise<string> {
    try {
        await work
    } catch (error) {
        let current: unknown = error
        while (current && typeof current === "object") {
            if (
                "constraint" in current &&
                typeof current.constraint === "string"
            )
                return current.constraint
            current = "cause" in current ? current.cause : undefined
        }
        throw error
    }
    assert.fail("expected a constraint violation")
}

async function seedUsers() {
    const { db } = await connect()
    const run = randomUUID()
    const userId = `rf-user-${run}`
    const otherId = `rf-other-${run}`
    const rssLink = `https://example.com/${run}/feed.xml`
    await db.insert(schema.users).values([
        { id: userId, email: `${userId}@example.com`, createdAt: at },
        { id: otherId, email: `${otherId}@example.com`, createdAt: at },
    ])
    await db.insert(schema.sources).values({ rssLink, lastFetchAt: at })
    await db.insert(schema.subscriptions).values({ userId, rssLink })
    return { db, run, userId, otherId, rssLink }
}

test(
    "Topics nest within one user and hold that user's Subscriptions",
    { skip },
    async () => {
        const { db, run, userId, otherId, rssLink } = await seedUsers()
        const tech = `${run}-tech`
        const code = `${run}-code`
        await db.insert(schema.topics).values([
            { id: tech, userId, name: "Tech", position: 0 },
            { id: code, userId, parentId: tech, name: "Programming" },
        ])
        await db
            .update(schema.subscriptions)
            .set({ topicId: code, position: 2 })
            .where(eq(schema.subscriptions.userId, userId))
        const [saved] = await db
            .select({
                topicId: schema.subscriptions.topicId,
                position: schema.subscriptions.position,
            })
            .from(schema.subscriptions)
            .where(eq(schema.subscriptions.userId, userId))
        assert.deepEqual(saved, { topicId: code, position: 2 })

        assert.equal(
            await violation(
                db.insert(schema.topics).values({
                    id: `${run}-foreign`,
                    userId: otherId,
                    parentId: tech,
                    name: "Not mine",
                }),
            ),
            "topics_parent_fk",
        )
        assert.equal(
            await violation(
                db
                    .update(schema.topics)
                    .set({ parentId: tech })
                    .where(eq(schema.topics.id, tech)),
            ),
            "topics_parent_check",
        )
        assert.equal(
            await violation(
                db
                    .insert(schema.topics)
                    .values({ id: `${run}-blank`, userId, name: "  " }),
            ),
            "topics_name_check",
        )
        await db.insert(schema.topics).values({
            id: `${run}-other-topic`,
            userId: otherId,
            name: "Theirs",
        })
        assert.equal(
            await violation(
                db
                    .update(schema.subscriptions)
                    .set({ topicId: `${run}-other-topic` })
                    .where(eq(schema.subscriptions.rssLink, rssLink)),
            ),
            "subscriptions_topic_fk",
        )
        assert.equal(
            await violation(
                db
                    .update(schema.subscriptions)
                    .set({ position: -1 })
                    .where(eq(schema.subscriptions.rssLink, rssLink)),
            ),
            "subscriptions_position_check",
        )
    },
)

test(
    "shortcut settings are a key map and playback positions are not negative",
    { skip },
    async () => {
        const { db, run, userId, rssLink } = await seedUsers()
        await db
            .update(schema.users)
            .set({ shortcuts: { "post.next": "j", "nav.newPosts": "g n" } })
            .where(eq(schema.users.id, userId))
        const [user] = await db
            .select({ shortcuts: schema.users.shortcuts })
            .from(schema.users)
            .where(eq(schema.users.id, userId))
        assert.deepEqual(user?.shortcuts, {
            "post.next": "j",
            "nav.newPosts": "g n",
        })
        assert.equal(
            await violation(
                db
                    .update(schema.users)
                    .set({
                        shortcuts: ["j"] as unknown as Record<string, string>,
                    })
                    .where(eq(schema.users.id, userId)),
            ),
            "users_shortcuts_check",
        )

        await db.insert(schema.posts).values({
            id: `${run}-post`,
            rssLink,
            title: "t",
            link: "l",
            pubDate: at,
            content: "c",
            contentSnippet: "s",
            summary: "s",
        })
        await db.insert(schema.userPosts).values({
            userId,
            postId: `${run}-post`,
            rssLink,
            readState: "unread",
            playbackPosition: 30,
            playbackDuration: 600,
            playbackUpdatedAt: at,
        })
        const update = (
            values: Partial<typeof schema.userPosts.$inferInsert>,
        ) =>
            db
                .update(schema.userPosts)
                .set(values)
                .where(eq(schema.userPosts.userId, userId))
        assert.equal(
            await violation(update({ playbackPosition: -1 })),
            "user_posts_playback_check",
        )
        assert.equal(
            await violation(update({ playbackDuration: 0 })),
            "user_posts_playback_check",
        )
        // A position and its saved time come together; a duration only with a position.
        assert.equal(
            await violation(update({ playbackUpdatedAt: null })),
            "user_posts_playback_check",
        )
        assert.equal(
            await violation(
                update({ playbackPosition: null, playbackUpdatedAt: null }),
            ),
            "user_posts_playback_check",
        )
        await update({
            playbackPosition: null,
            playbackDuration: null,
            playbackUpdatedAt: null,
        })
        await update({ playbackPosition: 0, playbackUpdatedAt: at })
    },
)

test(
    "migration 0012 keeps only per-user Post states that differ from the default and tightens playback",
    { skip },
    async () => {
        await withDatabaseBefore(
            "0012_sparse_user_posts",
            async (pool, migrateRest) => {
                const feed = "https://example.com/sparse.xml"
                await pool.query(
                    `insert into users (id, email, created_at) values ('u', 'u@example.com', now())`,
                )
                await pool.query(
                    `insert into sources (rss_link, last_fetch_at) values ($1, now())`,
                    [feed],
                )
                const rows: [string, string, string][] = [
                    // [post id, columns, values]
                    ["default", "read_state", "'read'"],
                    ["unread", "read_state", "'unread'"],
                    ["favorite", "read_state, favorite_at", "'read', now()"],
                    ["later", "read_state, later_at", "'read', now()"],
                    [
                        "playback",
                        "read_state, playback_position, playback_duration, playback_updated_at",
                        "'read', 30, 600, now()",
                    ],
                    ["batch", "read_state, read_batch", "'read', 'b1'"],
                    // Playback readers never saw as a position: no position, so the default.
                    [
                        "half-playback",
                        "read_state, playback_duration",
                        "'read', 600",
                    ],
                    [
                        "past-end",
                        "read_state, playback_position, playback_duration, playback_updated_at",
                        "'read', 700, 600, now()",
                    ],
                    [
                        "unread-half-playback",
                        "read_state, playback_position",
                        "'unread', 30",
                    ],
                ]
                for (const [id, columns, values] of rows) {
                    await pool.query(
                        `insert into posts (id, rss_link, title, link, content, content_snippet, summary)
                         values ($1, $2, 't', 'l', 'c', 's', 's')`,
                        [id, feed],
                    )
                    await pool.query(
                        `insert into user_posts (user_id, post_id, rss_link, ${columns})
                         values ('u', $1, $2, ${values})`,
                        [id, feed],
                    )
                }

                await migrateRest()

                const kept = await pool.query<{
                    post_id: string
                    read_state: string
                    playback_position: number | null
                    playback_duration: number | null
                }>(
                    `select post_id, read_state, playback_position, playback_duration
                     from user_posts order by post_id`,
                )
                assert.deepEqual(
                    kept.rows.map((row) => [
                        row.post_id,
                        row.read_state,
                        row.playback_position,
                        row.playback_duration,
                    ]),
                    [
                        ["batch", "read", null, null],
                        ["favorite", "read", null, null],
                        ["later", "read", null, null],
                        ["playback", "read", 30, 600],
                        ["unread", "unread", null, null],
                        ["unread-half-playback", "unread", null, null],
                    ],
                )
            },
        )
    },
)
