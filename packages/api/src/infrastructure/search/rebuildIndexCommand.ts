import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { rebuildSearchIndex } from "../../application/search/rebuildSearchIndex.js"
import type { Config } from "../config/configPlugin.js"
import { DatabaseHandle } from "../db/databaseHandle.js"
import { poolConfig } from "../db/poolConfig.js"
import { postgresRepositories } from "../db/postgresRepositories.js"
import * as schema from "../db/schema.js"
import { postIndexFromConfig } from "./searchConfig.js"

type RebuildConfig = Pick<
    Config,
    | "DATABASE_URL"
    | "ELASTICSEARCH_URL"
    | "ELASTICSEARCH_USERNAME"
    | "ELASTICSEARCH_PASSWORD"
>

/**
 * `pnpm --filter api search:rebuild`: builds the search index from PostgreSQL,
 * the first time and again after a change to its text rules or a data loss.
 */
export async function rebuildIndexCommand(
    config: RebuildConfig,
    print: (line: string) => void,
): Promise<"off" | { indexed: number; refused: string[] }> {
    const index = postIndexFromConfig(config)
    if (!index) {
        print("Search is off (ELASTICSEARCH_URL is not set): nothing to build.")
        return "off"
    }
    const pool = new Pool({
        connectionString: config.DATABASE_URL,
        ...poolConfig,
    })
    try {
        const database = new DatabaseHandle(drizzle(pool, { schema }), pool)
        const { posts, searchChanges } = postgresRepositories(database)
        const result = await rebuildSearchIndex({
            changes: searchChanges,
            posts,
            index,
            exclusively: (work) =>
                database.withLock("search:rebuild", () => work()),
        })
        print(
            `Indexed ${result.indexed} Posts; readers search the new index now.`,
        )
        for (const id of result.refused)
            print(`Elasticsearch refused the Post ${id}`)
        return result
    } finally {
        await pool.end()
    }
}
