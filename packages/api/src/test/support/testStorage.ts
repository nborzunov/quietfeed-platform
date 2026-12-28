import { randomUUID } from "node:crypto"
import { after } from "node:test"
import { drizzle } from "drizzle-orm/node-postgres"
import pg from "pg"
import type { Transaction } from "../../application/transaction.js"
import type { Digest } from "../../domain/digests/digest.js"
import type { ImageAsset } from "../../domain/images/imageAsset.js"
import type { EmailDelivery } from "../../domain/notifications/emailDelivery.js"
import type { Notification } from "../../domain/notifications/notification.js"
import type { NotificationSettings } from "../../domain/notifications/notificationSettings.js"
import type { Post } from "../../domain/posts/post.js"
import type { Source } from "../../domain/sources/source.js"
import type { SourceHistory } from "../../domain/sources/sourceHistory.js"
import type { Subscription } from "../../domain/subscriptions/subscription.js"
import type { TopicTree } from "../../domain/topics/topicTree.js"
import type { UserPost } from "../../domain/userPosts/userPost.js"
import type { User } from "../../domain/users/user.js"
import type { Database } from "../../infrastructure/db/database.js"
import { DatabaseHandle } from "../../infrastructure/db/databaseHandle.js"
import { migrateWithLock } from "../../infrastructure/db/migrateWithLock.js"
import { postgresRepositories } from "../../infrastructure/db/postgresRepositories.js"
import * as schema from "../../infrastructure/db/schema.js"

/** What storage already holds when a test starts. */
export type StoredState = {
    users?: User[]
    notificationSettings?: NotificationSettings[]
    sources?: Source[]
    sourceHistories?: SourceHistory[]
    posts?: Post[]
    subscriptions?: Subscription[]
    topicTrees?: TopicTree[]
    userPosts?: UserPost[]
    digests?: Digest[]
    notifications?: Notification[]
    emailDeliveries?: EmailDelivery[]
    imageAssets?: ImageAsset[]
}

export type TestStorage = Awaited<ReturnType<typeof testStorage>>

/** Time as the database tells it; undefined leaves PostgreSQL its own clock. */
let databaseClock: (() => Date) | undefined

/** Tells PostgreSQL the test's time before each statement. */
class ClockedClient extends pg.Client {
    #told = ""

    // `pg` declares many overloads; this one only passes its arguments on.
    override query(...args: unknown[]): never {
        const send = super.query.bind(this) as (...args: unknown[]) => never
        const now = databaseClock?.().toISOString() ?? ""
        if (now !== this.#told) {
            this.#told = now
            const told: Promise<unknown> = send(
                "select set_config('test.now', $1, false)",
                [now],
            )
            // A failed transaction refuses it: tell the time again next time.
            told.catch(() => (this.#told = "unknown"))
        }
        return send(...args)
    }
}

/**
 * Puts a `now()` that reads `test.now` in front of PostgreSQL's own, for
 * queries and for column defaults.
 */
const TEST_CLOCK = `
    create function public.now() returns timestamptz language sql stable as $$
        select coalesce(
            nullif(current_setting('test.now', true), '')::timestamptz,
            pg_catalog.now()
        )
    $$;
    do $$
    declare col record;
    begin
        for col in
            select table_name, column_name from information_schema.columns
            where table_schema = 'public' and column_default = 'now()'
        loop
            execute format(
                'alter table public.%I alter column %I set default public.now()',
                col.table_name, col.column_name
            );
        end loop;
    end $$;
`

/** This test file's own database. Files run at the same time, so none share. */
async function createDatabase() {
    const connectionString = process.env.TEST_DATABASE_URL
    if (!connectionString)
        throw new Error(
            "This test needs PostgreSQL. `pnpm test` and `pnpm test:related` start one in Docker; otherwise set TEST_DATABASE_URL to a disposable database.",
        )
    const name = `rf_test_${randomUUID().replaceAll("-", "")}`
    const admin = new pg.Pool({ connectionString, max: 1 })
    await admin.query(`create database ${name}`)
    const url = new URL(connectionString)
    url.pathname = `/${name}`
    const setup = new pg.Pool({ connectionString: url.toString(), max: 1 })
    await migrateWithLock(setup)
    await setup.query(TEST_CLOCK)
    const { rows } = await setup.query<{ name: string }>(
        "select format('%I', tablename) as name from pg_tables where schemaname = 'public'",
    )
    await setup.end()
    const pool = new pg.Pool({
        connectionString: url.toString(),
        Client: ClockedClient,
        // Nothing here has to survive a crash, so commits need not wait for the disk.
        options: "-c synchronous_commit=off -c search_path=public,pg_catalog",
    })
    return {
        pool,
        db: drizzle(pool, { schema }),
        // Much faster than TRUNCATE on tables this small. In one statement, so
        // foreign keys are checked when every table is empty.
        empty: `with ${rows.map(({ name }, i) => `t${i} as (delete from ${name})`).join(", ")} select;
            -- Deleting Posts records them for search after the statement above.
            delete from search_index_changes`,
        async drop() {
            await pool.end()
            // Waits for the pool's connections to close; forcing it would
            // report each as an error after the tests.
            await admin.query(`drop database ${name}`)
            await admin.end()
        },
    }
}

let created: ReturnType<typeof createDatabase> | undefined
after(async () => (await created)?.drop())

/** Refuses work from an earlier test, which would reach this test's rows. */
class TestDatabaseHandle extends DatabaseHandle {
    static #latest?: TestDatabaseHandle

    constructor(db: Database, pool: pg.Pool) {
        super(db, pool)
        TestDatabaseHandle.#latest = this
    }

    override get current(): Database {
        if (TestDatabaseHandle.#latest !== this)
            throw new Error(
                "This storage was replaced by a later testStorage() call",
            )
        return super.current
    }
}

/**
 * The repositories the app runs on, in a PostgreSQL database that holds only
 * the given state. Each call empties the test file's database, so a test uses
 * one storage at a time. `clock` replaces the database's `now()`, for tests
 * that move time.
 */
export async function testStorage(state: StoredState = {}, clock?: () => Date) {
    const { db, pool, empty } = await (created ??= createDatabase())
    const handle = new TestDatabaseHandle(db, pool)
    databaseClock = clock
    await pool.query(empty)
    const storage = {
        ...postgresRepositories(handle),
        transaction: ((work) => handle.transaction(work)) as Transaction,
        /** For a write no repository makes. */
        db,
    }
    await store(state, db, storage)
    return storage
}

/** Rows whose past the repositories cannot write are inserted; they write the rest. */
async function store(
    state: StoredState,
    db: Database,
    storage: ReturnType<typeof postgresRepositories>,
) {
    if (state.users?.length)
        await db.insert(schema.users).values(
            state.users.map(({ id, email, createdAt }) => ({
                id,
                email,
                createdAt,
            })),
        )
    for (const settings of state.notificationSettings ?? [])
        await storage.notificationSettings.save(settings)
    for (const source of state.sources ?? []) await storage.sources.save(source)
    for (const history of state.sourceHistories ?? [])
        await storage.sourceHistories.start(history)
    if (state.posts?.length)
        await db.insert(schema.posts).values(
            state.posts.map((post) => ({
                id: post.id,
                rssLink: post.rssLink,
                title: post.title,
                link: post.link,
                pubDate: post.publishedAt ?? null,
                content: post.content,
                contentSnippet: post.contentSnippet,
                summary: post.summary,
                imageUrl: post.imageUrl ?? null,
                discoveredAt: post.discoveredAt ?? null,
                lengthSeconds: post.lengthSeconds ?? null,
            })),
        )
    if (state.subscriptions?.length)
        await db.insert(schema.subscriptions).values(
            state.subscriptions.map((row) => ({
                userId: row.userId,
                rssLink: row.rssLink,
                subscribedAt: row.subscribedAt,
                removedAt: row.removedAt ?? null,
                notify: row.notify,
                notifyEmail: row.notifyEmail,
                notifyPush: row.notifyPush,
            })),
        )
    for (const tree of state.topicTrees ?? [])
        await storage.topics.save(await storage.topics.load(tree.userId), tree)
    if (state.userPosts?.length)
        await db.insert(schema.userPosts).values(
            state.userPosts.map((row) => ({
                userId: row.userId,
                postId: row.postId,
                rssLink: row.rssLink,
                readState: row.readState,
                favoriteAt: row.favoriteAt ?? null,
                laterAt: row.laterAt ?? null,
                playbackPosition: row.playback?.position ?? null,
                playbackDuration: row.playback?.duration ?? null,
                playbackUpdatedAt: row.playback?.updatedAt ?? null,
                mutedAt: row.mute?.at ?? null,
                muteReason: row.mute?.kind ?? null,
                muteRuleId: row.mute?.kind === "rule" ? row.mute.ruleId : null,
            })),
        )
    for (const digest of state.digests ?? [])
        await storage.digests.create(digest)
    if (state.notifications?.length)
        await storage.notifications.createMany(state.notifications)
    if (state.emailDeliveries?.length)
        await storage.emailDeliveries.enqueueMany(state.emailDeliveries)
    if (state.imageAssets?.length)
        await storage.imageAssets.registerMany(state.imageAssets)
}

/** `repository` with some methods replaced, for a test that makes storage fail or wait. */
export function replacing<T extends object>(
    repository: T,
    methods: Partial<T>,
): T {
    return Object.assign(Object.create(repository) as T, methods)
}
