import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Pool } from "pg"
import { loadConfig } from "../config/configPlugin.js"
import { migrationsFolder } from "./migrationsFolder.js"
import { poolConfig } from "./poolConfig.js"

const config = loadConfig()
const pool = new Pool({
    connectionString: config.DATABASE_URL,
    ...poolConfig,
})

try {
    await migrate(drizzle(pool), { migrationsFolder: migrationsFolder() })
} finally {
    await pool.end()
}
