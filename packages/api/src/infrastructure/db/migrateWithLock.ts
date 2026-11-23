import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import type { Pool } from "pg"
import { migrationsFolder } from "./migrationsFolder.js"

/** Arbitrary constant shared by every instance of this app. */
const MIGRATION_LOCK_KEY = 7_204_311_822

/**
 * Applies pending migrations under a PostgreSQL advisory lock, so instances
 * that start together migrate one at a time instead of racing.
 */
export async function migrateWithLock(pool: Pool): Promise<void> {
    const client = await pool.connect()
    try {
        await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_KEY])
        try {
            await migrate(drizzle(client), {
                migrationsFolder: migrationsFolder(),
            })
        } finally {
            await client.query("SELECT pg_advisory_unlock($1)", [
                MIGRATION_LOCK_KEY,
            ])
        }
    } finally {
        client.release()
    }
}
