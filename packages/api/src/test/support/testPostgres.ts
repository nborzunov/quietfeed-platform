import { randomUUID } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"
import { tsImport } from "tsx/esm/api"

// Node loads this file itself, before `--import tsx` applies.
const { docker, dockerAvailable, dockerRunPublished } = (await tsImport(
    "./dockerContainer.ts",
    import.meta.url,
)) as typeof import("./dockerContainer.js")

/*
 * Runs once around a whole test run (`--test-global-setup`): without a
 * TEST_DATABASE_URL, starts a disposable PostgreSQL for it. Test processes
 * inherit the address. It also names the Elasticsearch container of the run,
 * which the first search test starts (`elasticsearchContainer.ts`).
 */

const name = `rf-test-postgres-${randomUUID().slice(0, 8)}`
const searchName = `rf-test-elasticsearch-${randomUUID().slice(0, 8)}`
let started = false

export async function globalSetup() {
    process.env.TEST_ELASTICSEARCH_CONTAINER = searchName
    if (process.env.TEST_DATABASE_URL || !dockerAvailable()) return
    started = true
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
    process.env.TEST_DATABASE_URL = `postgres://postgres:test@127.0.0.1:${port}/postgres`
}

export function globalTeardown() {
    if (started) docker(["rm", "-f", "-v", name])
    // Nothing to remove when no search test ran.
    if (dockerAvailable()) docker(["rm", "-f", "-v", searchName])
}
