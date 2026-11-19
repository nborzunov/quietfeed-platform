import type { Pool } from "pg"
import { drizzle } from "drizzle-orm/node-postgres"
import * as schema from "./schema.js"
import { AsyncLocalStorage } from "node:async_hooks"
import type { Database } from "./database.js"

export class DatabaseHandle {
    private readonly storage = new AsyncLocalStorage<Database>()

    constructor(
        private readonly root: Database,
        private readonly pool: Pool,
    ) {}

    get current(): Database {
        return this.storage.getStore() ?? this.root
    }

    async withLock<T>(
        key: string,
        work: (overlapped?: boolean) => Promise<T>,
    ): Promise<T> {
        const client = await this.pool.connect()
        try {
            const result = await client.query<{ locked: boolean }>(
                "select pg_try_advisory_lock(hashtextextended($1, 0)) as locked",
                [key],
            )
            const overlapped = !result.rows[0]!.locked
            if (overlapped)
                await client.query(
                    "select pg_advisory_lock(hashtextextended($1, 0))",
                    [key],
                )
            return await this.storage.run(drizzle(client, { schema }), () =>
                work(overlapped),
            )
        } finally {
            try {
                await client.query(
                    "select pg_advisory_unlock(hashtextextended($1, 0))",
                    [key],
                )
            } finally {
                client.release()
            }
        }
    }

    transaction<T>(work: () => Promise<T>): Promise<T> {
        return this.current.transaction((tx) => {
            return this.storage.run(tx as unknown as Database, work)
        })
    }
}
