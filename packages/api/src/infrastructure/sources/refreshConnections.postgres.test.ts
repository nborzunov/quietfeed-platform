import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, test } from "node:test"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { refreshPostsAndSource } from "../../application/sources/refreshSource.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import { until } from "../../test/support/testQueues.js"
import { DatabaseHandle } from "../db/databaseHandle.js"
import { poolConfig, refreshConnections } from "../db/poolConfig.js"
import { postgresRepositories } from "../db/postgresRepositories.js"
import * as schema from "../db/schema.js"

/*
 * A refresh keeps a database connection while it waits for the other site
 * (`DatabaseHandle.withLock`), so only some may run at once (#130).
 */

const { skip, connect } = postgresTestDatabase()
const pools: Pool[] = []
after(() => Promise.all(pools.map((pool) => pool.end())))

/** An instance of the app, with the app's own pool. */
function instance() {
    const pool = new Pool({
        ...poolConfig,
        connectionString: process.env.TEST_DATABASE_URL,
    })
    pools.push(pool)
    const handle = new DatabaseHandle(drizzle(pool, { schema }), pool)
    return {
        ...featuresOff,
        ...postgresRepositories(handle),
        transaction: handle.transaction.bind(handle),
    }
}

test(
    "more slow refreshes than the pool has connections hold up no other query, and no Source is asked twice",
    { skip },
    async () => {
        await connect()
        const instances = [instance(), instance()]
        const run = randomUUID()
        const links = Array.from(
            { length: poolConfig.max + 5 },
            (_, index) => `https://slow.example/${run}/${index}`,
        )
        const now = new Date()
        const asked: string[] = []
        let answer!: () => void
        const slowSite = new Promise<void>((resolve) => {
            answer = resolve
        })
        const feeds = {
            async fetch(rssLink: string) {
                asked.push(rssLink)
                await slowSite
                return { title: "Slow", fetchedAt: now, items: [] }
            },
        }
        // Both instances refresh every Source: the second also waits for the
        // locks of the first, which takes connections too.
        const refreshes = instances.flatMap((deps) =>
            links.map((link) =>
                refreshPostsAndSource(link, { ...deps, feeds }, "manual", now),
            ),
        )
        const outcomes = Promise.allSettled(refreshes)
        try {
            await until(() => asked.length >= refreshConnections.readers)
            for (const deps of instances) {
                const startedAt = performance.now()
                await Promise.all(
                    Array.from({ length: 20 }, () =>
                        deps.sources.findByLink(links[0]!),
                    ),
                )
                assert.ok(performance.now() - startedAt < 2_000)
            }
        } finally {
            answer()
        }

        for (const outcome of await outcomes) {
            assert.equal(outcome.status, "fulfilled")
            assert.equal(outcome.value.source?.title, "Slow")
        }
        assert.deepEqual(asked.toSorted(), links.toSorted())
    },
)
