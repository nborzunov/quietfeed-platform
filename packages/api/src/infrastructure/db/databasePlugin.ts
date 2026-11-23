import fp from "fastify-plugin"
import { drizzle } from "drizzle-orm/node-postgres"
import fastifyPostgres from "@fastify/postgres"
import type { Pool } from "pg"
import type { Database } from "./database.js"
import { migrateWithLock } from "./migrateWithLock.js"
import { poolConfig } from "./poolConfig.js"
import * as schema from "./schema.js"

declare module "fastify" {
    interface FastifyInstance {
        db: Database
        checkDatabaseHealth: () => Promise<boolean>
    }
}

export const databasePlugin = fp(
    async function databasePlugin(fastify) {
        await fastify.register(fastifyPostgres, {
            connectionString: fastify.config.DATABASE_URL,
            ...poolConfig,
        })

        const db = drizzle(fastify.pg.pool as Pool, { schema })
        await migrateWithLock(fastify.pg.pool as Pool)

        fastify.decorate("db", db)
        fastify.decorate("checkDatabaseHealth", async () => {
            try {
                await fastify.pg.query("SELECT 1")
                return true
            } catch {
                return false
            }
        })
    },
    {
        name: "database",
        dependencies: ["config"],
    },
)
