import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { retryPlatform } from "../../application/sources/retryPlatform.js"
import { PLATFORM_GROUPS } from "../../domain/sources/platformHealth.js"
import { platformsOff, type Config } from "../config/configPlugin.js"
import { DatabaseHandle } from "../db/databaseHandle.js"
import { poolConfig } from "../db/poolConfig.js"
import { postgresRepositories } from "../db/postgresRepositories.js"
import * as schema from "../db/schema.js"

/**
 * `pnpm --filter api sources:retry <platform>`: lets the unreachable Sources
 * of one platform be tried again (`retryPlatform`). False when it was called
 * without a platform it knows, and then it connects to nothing.
 */
export async function retrySourcesCommand(
    name: string | undefined,
    config: Pick<Config, "DATABASE_URL" | "PLATFORMS_OFF">,
    print: (line: string) => void,
): Promise<boolean> {
    const platform = PLATFORM_GROUPS.find((group) => group === name)
    if (!platform) {
        print(`Name one platform: ${PLATFORM_GROUPS.join(", ")}.`)
        return false
    }
    const off = platformsOff(config)
    const pool = new Pool({
        connectionString: config.DATABASE_URL,
        ...poolConfig,
    })
    try {
        const database = new DatabaseHandle(drizzle(pool, { schema }), pool)
        const changed = await retryPlatform(
            platform,
            {
                ...postgresRepositories(database),
                transaction: (work) => database.transaction(work),
            },
            new Date(),
        )
        print(
            `${platform}: ${changed.sources} unreachable Sources and ${changed.olderPosts} stopped loads of older Posts will be tried again within three hours.`,
        )
        if (off.includes(platform))
            print(
                `${platform} is switched off (PLATFORMS_OFF): that starts once it is on.`,
            )
        return true
    } finally {
        await pool.end()
    }
}
