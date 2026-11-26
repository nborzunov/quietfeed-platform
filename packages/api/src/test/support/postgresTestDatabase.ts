import { after } from "node:test"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { DatabaseHandle } from "../../infrastructure/db/databaseHandle.js"
import { migrateWithLock } from "../../infrastructure/db/migrateWithLock.js"
import * as schema from "../../infrastructure/db/schema.js"

/** One migrated pool per test file. Each test still seeds its own rows. */
export function postgresTestDatabase(logQuery?: (query: string) => void) {
    const connectionString = process.env.TEST_DATABASE_URL
    if (!connectionString && process.env.REQUIRE_DATABASE_TESTS === "1")
        throw new Error(
            "TEST_DATABASE_URL is required for PostgreSQL verification",
        )

    const pool = connectionString ? new Pool({ connectionString }) : undefined
    after(() => pool?.end())

    async function prepare(pool: Pool) {
        await migrateWithLock(pool)
        const db = drizzle(pool, { schema, logger: logQuery && { logQuery } })
        return { db, handle: new DatabaseHandle(db, pool) }
    }

    let database: ReturnType<typeof prepare> | undefined
    return {
        skip: !pool && "TEST_DATABASE_URL is not set",
        connect() {
            if (!pool) throw new Error("TEST_DATABASE_URL is not set")
            return (database ??= prepare(pool))
        },
    }
}
