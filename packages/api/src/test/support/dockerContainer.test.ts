import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createServer } from "node:net"
import { test } from "node:test"
import {
    docker,
    dockerRunPublished,
    freePort,
    skipWithoutDocker,
} from "./dockerContainer.js"

test(
    "a container whose chosen port was taken meanwhile is started on another one",
    { skip: skipWithoutDocker() },
    async () => {
        // Another process grabs the port between choosing and binding it.
        const taken = await freePort()
        const holder = createServer()
        await new Promise<void>((resolve) =>
            holder.listen(taken, "127.0.0.1", resolve),
        )
        const name = `media-crawler-test-port-${randomUUID().slice(0, 8)}`
        const picks = [taken]
        try {
            const port = await dockerRunPublished({
                name,
                containerPort: 6379,
                image: ["redis:7"],
                pickPort: async () => picks.shift() ?? freePort(),
            })
            assert.notEqual(port, taken)
            assert.equal(
                docker([
                    "inspect",
                    "-f",
                    "{{.State.Running}}",
                    name,
                ]).stdout.trim(),
                "true",
            )
        } finally {
            docker(["rm", "-f", "-v", name])
            holder.close()
        }
    },
)
