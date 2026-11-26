import { randomUUID } from "node:crypto"
import { docker, dockerRunPublished } from "./dockerContainer.js"
import { setTimeout as sleep } from "node:timers/promises"

/*
 * Disposable Redis in Docker for integration tests. Tests skip when Docker is
 * unavailable, like the PostgreSQL tests skip without TEST_DATABASE_URL.
 */

export {
    dockerAvailable,
    freePort,
    skipWithoutDocker,
} from "./dockerContainer.js"

const IMAGE = "redis:7"

export interface RedisContainer {
    url: string
    /** Stops Redis (data kept by AOF); clients see it go away. */
    stop(): Promise<void>
    /** Starts it again on the same port and waits until it answers. */
    start(): Promise<void>
    remove(): void
}

export async function startRedisContainer(): Promise<RedisContainer> {
    const name = `media-crawler-test-redis-${randomUUID().slice(0, 8)}`
    const port = await dockerRunPublished({
        name,
        containerPort: 6379,
        image: [IMAGE, "redis-server", "--appendonly", "yes"],
    })

    const waitUntilReady = async () => {
        for (let attempt = 0; attempt < 100; attempt += 1) {
            const ping = docker(["exec", name, "redis-cli", "ping"], 10_000)
            if (ping.stdout.trim() === "PONG") return
            await sleep(100)
        }
        throw new Error("Redis did not become ready")
    }
    await waitUntilReady()

    return {
        url: `redis://127.0.0.1:${port}`,
        async stop() {
            const result = docker(["stop", "--time", "5", name])
            if (result.status !== 0) throw new Error(result.stderr)
        },
        async start() {
            const result = docker(["start", name])
            if (result.status !== 0) throw new Error(result.stderr)
            await waitUntilReady()
        },
        remove() {
            docker(["rm", "-f", "-v", name])
        },
    }
}
