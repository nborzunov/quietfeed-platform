import { Pool } from "pg"
import { loadConfig } from "../config/configPlugin.js"
import { migrateWithLock } from "./migrateWithLock.js"
import { poolConfig } from "./poolConfig.js"

const config = loadConfig()
const pool = new Pool({
    connectionString: config.DATABASE_URL,
    ...poolConfig,
})

try {
    await migrateWithLock(pool)
} finally {
    await pool.end()
}
