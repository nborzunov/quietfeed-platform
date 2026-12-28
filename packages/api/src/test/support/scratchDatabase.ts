import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Pool } from "pg"
import { migrateWithLock } from "../../infrastructure/db/migrateWithLock.js"
import { migrationsFolder } from "../../infrastructure/db/migrationsFolder.js"
import * as schema from "../../infrastructure/db/schema.js"

/** PostgreSQL's `object_in_use`. */
const IN_USE = "55006"

/** Runs `work` on a scratch database migrated up to (not including) `tag`. */
export async function withDatabaseBefore(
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

/**
 * Runs `work` on a fully migrated scratch database of its own, for tests
 * that act on a whole table and must not see other test files' rows.
 */
export async function withScratchDatabase(work: (pool: Pool) => Promise<void>) {
    const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
    const name = `rf_scratch_${randomUUID().replaceAll("-", "")}`
    try {
        await admin.query(`create database ${name}`)
        const url = new URL(process.env.TEST_DATABASE_URL!)
        url.pathname = `/${name}`
        const pool = new Pool({ connectionString: url.toString() })
        try {
            await migrateWithLock(pool)
            await work(pool)
        } finally {
            await pool.end()
        }
    } finally {
        await admin.query(`drop database if exists ${name}`)
        await admin.end()
    }
}

/**
 * An empty database next to TEST_DATABASE_URL, for tests that start the app:
 * it migrates the database itself and sees no other test's rows.
 */
export async function createScratchDatabase() {
    const name = `rf_app_${randomUUID().replaceAll("-", "").slice(0, 12)}`
    const connectionString = process.env.TEST_DATABASE_URL!
    const admin = new Pool({ connectionString, max: 1 })
    await admin.query(`create database ${name}`)
    const url = new URL(connectionString)
    url.pathname = `/${name}`
    return {
        url: url.toString(),
        async drop() {
            // `pool.end()` returns before its connections have closed. A plain
            // drop waits 5 seconds for them; a forced one ends them with an
            // error that nobody handles, so it is only for those left open.
            try {
                await admin.query(`drop database if exists ${name}`)
            } catch (error) {
                if ((error as { code?: string }).code !== IN_USE) throw error
                await admin.query(
                    `drop database if exists ${name} with (force)`,
                )
            }
            await admin.end()
        },
    }
}
