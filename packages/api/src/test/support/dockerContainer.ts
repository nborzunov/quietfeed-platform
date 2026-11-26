import { spawnSync } from "node:child_process"
import { createServer } from "node:net"

/* Shared helpers for disposable Docker containers in tests (Redis, MinIO). */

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
