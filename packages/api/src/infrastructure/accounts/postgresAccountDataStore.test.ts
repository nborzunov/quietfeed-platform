import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq, getTableColumns } from "drizzle-orm"
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core"
import { User } from "../../domain/users/user.js"
import {
    accountFixtureIds,
    accountFixtures,
    type AccountFixture,
} from "../../test/support/accountDataFixtures.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import type { Database } from "../db/database.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import * as schema from "../db/schema.js"
import { PostgresUserRepository } from "../users/postgresUserRepository.js"
import { PostgresAccountDataStore } from "./postgresAccountDataStore.js"
import { userDataInventory } from "./userDataInventory.js"

const { skip, connect } = postgresTestDatabase()

/*
 * Generic over the inventory: each table's expectations come from its seed fixture,
 * so a new inventory entry is exercised here without new test code.
 */

/** The export format contract. Changing a column here is a format change. */
const EXPORT_COLUMNS: Record<string, string[]> = {
    profile: [
        "createdAt",
        "digestEmail",
        "digestEnabled",
        "digestFrequency",
        "digestPush",
        "digestTime",
        "digestWeekday",
        "email",
        "emailEnabled",
        "id",
        "lastActiveAt",
        "pushEnabled",
        "searchText",
        "shortcuts",
        "timezone",
    ],
    sources: ["imageUrl", "kind", "lastFetchAt", "rssLink", "title"],
    posts: [
        "content",
        "contentSnippet",
        "discoveredAt",
        "id",
        "imageUrl",
        "isShort",
        "link",
        "pubDate",
        "rssLink",
        "summary",
        "title",
    ],
    topics: ["createdAt", "id", "name", "parentId", "position", "userId"],
    subscriptions: [
        "hideShorts",
        "notify",
        "notifyEmail",
        "notifyPush",
        "position",
        "removedAt",
        "rssLink",
        "subscribedAt",
        "topicId",
        "userId",
    ],
    muteRules: [
        "createdAt",
        "expiresAt",
        "field",
        "id",
        "phrase",
        "rssLink",
        "scope",
        "topicId",
        "userId",
    ],
    importRuns: ["finishedAt", "id", "round", "startedAt", "userId"],
    importEntries: [
        "error",
        "link",
        "outcome",
        "position",
        "runId",
        "title",
        "topicId",
    ],
    userPosts: [
        "favoriteAt",
        "laterAt",
        "muteReason",
        "muteRuleId",
        "mutedAt",
        "playbackDuration",
        "playbackPosition",
        "playbackUpdatedAt",
        "postId",
        "readState",
        "rssLink",
        "userId",
    ],
    digests: [
        "createdAt",
        "frequency",
        "id",
        "periodEnd",
        "periodStart",
        "userId",
    ],
    digestPosts: ["digestId", "position", "postId", "rssLink"],
    notifications: [
        "createdAt",
        "dedupeKey",
        "digestId",
        "id",
        "payload",
        "postId",
        "readAt",
        "rssLink",
        "type",
        "userId",
    ],
    pushDevices: ["browser", "createdAt", "id", "os"],
}

const tableName = (table: PgTable) => getTableConfig(table).name

/** Identity of a row by its primary key, using the table's TypeScript column keys. */
function rowKey(table: PgTable, row: Record<string, unknown>): string {
    const config = getTableConfig(table)
    const primary = new Set([
        ...config.columns.filter((c) => c.primary).map((c) => c.name),
        ...config.primaryKeys.flatMap((key) => key.columns.map((c) => c.name)),
    ])
    const keys = Object.entries(getTableColumns(table))
        .filter(([, column]) => primary.has(column.name))
        .map(([key]) => key)
        .sort()
    return JSON.stringify(keys.map((key) => row[key]))
}

const keysOf = (table: PgTable, rows: Record<string, unknown>[]) =>
    rows.map((row) => rowKey(table, row)).sort()

async function withDatabase(
    work: (context: {
        db: Database
        handle: DatabaseHandle
        store: PostgresAccountDataStore
        ids: ReturnType<typeof accountFixtureIds>
        fixtures: Record<string, AccountFixture>
        owner: User
        other: User
    }) => Promise<void>,
) {
    const { db, handle } = await connect()
    const ids = accountFixtureIds(randomUUID())
    const fixtures = accountFixtures(ids)
    for (const entry of userDataInventory) {
        const fixture = fixtures[tableName(entry.table)]!
        const rows = [...fixture.owner, ...fixture.shared, ...fixture.other]
        if (rows.length > 0) await db.insert(entry.table).values(rows)
    }
    const owner = new User({
        id: ids.owner,
        email: ids.ownerEmail,
        createdAt: new Date(),
    })
    const other = new User({
        id: ids.other,
        email: ids.otherEmail,
        createdAt: new Date(),
    })
    await work({
        db,
        handle,
        store: new PostgresAccountDataStore(handle),
        ids,
        fixtures,
        owner,
        other,
    })
}

/** Rows of a table that this run seeded and that are still present. */
async function remaining(
    db: Database,
    table: PgTable,
    fixture: AccountFixture,
): Promise<string[]> {
    const seeded = new Set(
        keysOf(table, [...fixture.owner, ...fixture.shared, ...fixture.other]),
    )
    const rows = (await db.select().from(table)) as Record<string, unknown>[]
    return keysOf(table, rows).filter((key) => seeded.has(key))
}

test(
    "export contains exactly the account's rows for every section",
    { skip },
    async () => {
        await withDatabase(async ({ store, fixtures, owner, other }) => {
            const ownerExport = await store.collect(owner)
            const otherExport = await store.collect(other)
            for (const entry of userDataInventory) {
                const name = tableName(entry.table)
                const fixture = fixtures[name]!
                if ("excluded" in entry.export) continue
                const section = entry.export.section
                assert.deepEqual(
                    keysOf(entry.table, ownerExport[section] as never),
                    keysOf(entry.table, [...fixture.owner, ...fixture.shared]),
                    `owner's ${section} section`,
                )
                assert.deepEqual(
                    keysOf(entry.table, otherExport[section] as never),
                    keysOf(entry.table, [...fixture.other, ...fixture.shared]),
                    `other user's ${section} section`,
                )
            }
        })
    },
)

test("export section shapes match the format contract", { skip }, async () => {
    await withDatabase(async ({ store, owner }) => {
        const exported = await store.collect(owner)
        assert.deepEqual(
            Object.keys(exported).sort(),
            Object.keys(EXPORT_COLUMNS).sort(),
            "A new section needs an EXPORT_COLUMNS entry",
        )
        for (const [section, rows] of Object.entries(exported)) {
            assert.ok(rows.length > 0, `${section} has seeded rows`)
            for (const row of rows)
                assert.deepEqual(
                    Object.keys(row as object).sort(),
                    EXPORT_COLUMNS[section],
                    `${section} columns`,
                )
        }
    })
})

test("export never includes authentication secrets", { skip }, async () => {
    await withDatabase(async ({ store, fixtures, owner }) => {
        const text = JSON.stringify(await store.collect(owner))
        for (const row of fixtures.sessions!.owner)
            assert.ok(!text.includes(String(row.tokenHash)))
        for (const row of fixtures.sign_in_codes!.owner)
            assert.ok(!text.includes(String(row.codeHash)))
    })
})

test(
    "erasure removes every owner row, keeps shared and other users' rows",
    { skip },
    async () => {
        await withDatabase(
            async ({ db, handle, store, fixtures, owner, other }) => {
                const otherBefore = await store.collect(other)
                await handle.transaction(() => store.erase(owner))
                for (const entry of userDataInventory) {
                    const name = tableName(entry.table)
                    const fixture = fixtures[name]!
                    assert.deepEqual(
                        await remaining(db, entry.table, fixture),
                        keysOf(entry.table, [
                            ...fixture.shared,
                            ...fixture.other,
                        ]),
                        `${name} after erasure`,
                    )
                }
                assert.deepEqual(await store.collect(other), otherBefore)
                assert.deepEqual(await store.collect(owner), {
                    profile: [],
                    sources: [],
                    posts: [],
                    topics: [],
                    subscriptions: [],
                    muteRules: [],
                    userPosts: [],
                    importRuns: [],
                    importEntries: [],
                    digests: [],
                    digestPosts: [],
                    notifications: [],
                    pushDevices: [],
                })
            },
        )
    },
)

test(
    "a failed erasure transaction leaves every row in place",
    { skip },
    async () => {
        await withDatabase(async ({ db, handle, store, fixtures, owner }) => {
            await assert.rejects(
                handle.transaction(async () => {
                    await store.erase(owner)
                    throw new Error("interrupted")
                }),
                /interrupted/,
            )
            for (const entry of userDataInventory) {
                const fixture = fixtures[tableName(entry.table)]!
                assert.deepEqual(
                    await remaining(db, entry.table, fixture),
                    keysOf(entry.table, [
                        ...fixture.owner,
                        ...fixture.shared,
                        ...fixture.other,
                    ]),
                )
            }
        })
    },
)

test(
    "the erased email can register again as a new account",
    { skip },
    async () => {
        await withDatabase(async ({ handle, store, owner }) => {
            await handle.transaction(() => store.erase(owner))
            const users = new PostgresUserRepository(handle)
            const fresh = new User({
                id: `${owner.id}-again`,
                email: owner.email,
                createdAt: new Date(),
            })
            await users.save(fresh)
            assert.equal((await users.findByEmail(owner.email))?.id, fresh.id)
            const exported = await store.collect(fresh)
            assert.equal(exported.subscriptions!.length, 0)
            assert.equal(exported.userPosts!.length, 0)
        })
    },
)

test(
    "erasure waits for an in-flight refresh of the account's Sources",
    { skip },
    async () => {
        await withDatabase(async ({ db, handle, store, ids, owner }) => {
            // Refresh holds this lock (DatabaseHandle.withLock) while it saves a Source.
            let release!: () => void
            const released = new Promise<void>((resolve) => {
                release = resolve
            })
            let locked!: () => void
            const holding = new Promise<void>((resolve) => {
                locked = resolve
            })
            const refresh = handle.withLock(ids.ownerOnlySource, async () => {
                locked()
                await released
            })
            await holding
            let erased = false
            const erasure = handle
                .transaction(() => store.erase(owner))
                .then(() => {
                    erased = true
                })
            await new Promise((resolve) => setTimeout(resolve, 300))
            assert.equal(
                erased,
                false,
                "erasure must wait for the refresh lock",
            )
            release()
            await refresh
            await erasure
            const left = await db
                .select()
                .from(schema.sources)
                .where(eq(schema.sources.rssLink, ids.ownerOnlySource))
            assert.equal(left.length, 0)
        })
    },
)

test(
    "an API instance from before notification sequences can still erase an account",
    { skip },
    async () => {
        await withDatabase(async ({ db, handle, owner }) => {
            await assert.rejects(
                handle.transaction(async () => {
                    const { current } = handle
                    // It deletes every table it knows; the sequence row is not one.
                    for (const {
                        table,
                        erase,
                    } of userDataInventory.toReversed()) {
                        if (typeof erase !== "function") continue
                        if (table === schema.notificationSequences) continue
                        await erase(current, {
                            userId: owner.id,
                            email: owner.email,
                            sourceLinks: [],
                            exclusiveSourceLinks: [],
                        })
                    }
                    const left = await current
                        .select()
                        .from(schema.notificationSequences)
                        .where(
                            eq(schema.notificationSequences.userId, owner.id),
                        )
                    assert.deepEqual(left, [])
                    throw new Error("erased")
                }),
                /erased/,
            )
            const kept = await db
                .select()
                .from(schema.notificationSequences)
                .where(eq(schema.notificationSequences.userId, owner.id))
            assert.equal(kept.length, 1)
        })
    },
)
