import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { createServer } from "node:net"
import { setTimeout as sleep } from "node:timers/promises"

/*
 * Disposable Redis in Docker for integration tests. Tests skip when Docker is
 * unavailable, like the PostgreSQL tests skip without TEST_DATABASE_URL.
 */

const IMAGE = "redis:7"

export function docker(args: string[], timeout = 60_000) {
    return spawnSync("docker", args, { encoding: "utf8", timeout })
}

let available: boolean | undefined

export function dockerAvailable(): boolean {
    available ??=
        docker(["info", "--format", "{{.ServerVersion}}"], 15_000).status === 0
    return available
}

/** `skip` value for node:test: a reason string when Docker is missing. */
export function skipWithoutDocker(): string | false {
    return dockerAvailable() ? false : "Docker is not available"
}

export async function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = createServer()
        server.once("error", reject)
        server.listen(0, "127.0.0.1", () => {
            const address = server.address()
            server.close(() => {
                if (address && typeof address === "object")
                    resolve(address.port)
                else reject(new Error("No free port"))
            })
        })
    })
}

const BIND_CONFLICT = /address already in use|port is already allocated/i

/**
 * `docker run -d --name <name> -p 127.0.0.1:<port>:<containerPort> <image...>`
 * on a free host port. A free port can be taken between choosing it and
 * Docker binding it, so a bind conflict removes the container and tries
 * another port. (A fixed host port, unlike a Docker-assigned one, survives
 * `docker stop`/`start`, which the outage tests rely on.)
 */
export async function dockerRunPublished(input: {
    name: string
    containerPort: number
    image: string[]
    env?: string[]
    pickPort?: () => Promise<number>
    attempts?: number
}): Promise<number> {
    const pickPort = input.pickPort ?? freePort
    const attempts = input.attempts ?? 5
    for (let attempt = 1; ; attempt += 1) {
        const port = await pickPort()
        const run = docker(
            [
                "run",
                "-d",
                "--name",
                input.name,
                "-p",
                `127.0.0.1:${port}:${input.containerPort}`,
                ...(input.env ?? []).flatMap((entry) => ["-e", entry]),
                ...input.image,
            ],
            300_000,
        )
        if (run.status === 0) return port
        docker(["rm", "-f", "-v", input.name])
        if (attempt >= attempts || !BIND_CONFLICT.test(run.stderr))
            throw new Error(`Could not start ${input.name}: ${run.stderr}`)
    }
}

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
