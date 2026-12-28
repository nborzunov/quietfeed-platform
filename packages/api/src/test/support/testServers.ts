import { randomUUID } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"
import { tsImport } from "tsx/esm/api"

// Node loads this file itself, before `--import tsx` applies.
const { docker, dockerAvailable, dockerRunPublished } = (await tsImport(
    "./dockerContainer.ts",
    import.meta.url,
)) as typeof import("./dockerContainer.js")
const { startRedisContainer } = (await tsImport(
    "./redisContainer.ts",
    import.meta.url,
)) as typeof import("./redisContainer.js")

/*
 * Runs once around a whole test run (`--test-global-setup`): starts a
 * disposable PostgreSQL without a TEST_DATABASE_URL, and a disposable Redis
 * without a TEST_REDIS_URL. Test processes inherit the addresses. It also names
 * the run's Elasticsearch container, which the first search test starts
 * (`elasticsearchContainer.ts`).
 */

const started: (() => void)[] = []

export async function globalSetup() {
    const search = `rf-test-elasticsearch-${randomUUID().slice(0, 8)}`
    process.env.TEST_ELASTICSEARCH_CONTAINER = search
    // Nothing to remove when no search test ran.
    if (dockerAvailable())
        started.push(() => docker(["rm", "-f", "-v", search]))
    try {
        if (!process.env.TEST_REDIS_URL && dockerAvailable()) {
            const redis = await startRedisContainer()
            started.push(() => redis.remove())
            process.env.TEST_REDIS_URL = redis.url
        }
        if (!process.env.TEST_DATABASE_URL && dockerAvailable())
            process.env.TEST_DATABASE_URL = await startPostgres()
    } catch (error) {
        globalTeardown()
        throw error
    }
}

export function globalTeardown() {
    for (const remove of started.splice(0)) remove()
}

async function startPostgres(): Promise<string> {
    const name = `rf-test-postgres-${randomUUID().slice(0, 8)}`
    started.push(() => docker(["rm", "-f", "-v", name]))
    const port = await dockerRunPublished({
        name,
        containerPort: 5432,
        env: ["POSTGRES_PASSWORD=test"],
        // Nothing here has to survive a crash.
        image: ["postgres:17", "-c", "fsync=off", "-c", "max_connections=300"],
    })
    // The image starts a first server on its socket only, to set itself up.
    for (let attempt = 0; ; attempt++) {
        const ready = docker(["exec", name, "pg_isready", "-h", "127.0.0.1"])
        if (ready.status === 0) break
        if (attempt === 150)
            throw new Error(
                `PostgreSQL did not start: ${docker(["logs", name]).stderr}`,
            )
        await sleep(200)
    }
    return `postgres://postgres:test@127.0.0.1:${port}/postgres`
}
