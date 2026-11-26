import assert from "node:assert/strict"
import { test } from "node:test"
import { Queue } from "bullmq"
import Fastify from "fastify"
import { createRedisConnection } from "../redis/redisConnection.js"
import { parseAdminEmails } from "./adminAccess.js"
import { bullBoardPlugin } from "./bullBoardPlugin.js"

async function board(adminEmails: string | undefined) {
    // The page shell renders without Redis; port 1 refuses connections.
    const connection = createRedisConnection("redis://127.0.0.1:1", "producer")
    connection.on("error", () => {})
    const queue = new Queue("crawl", { connection })
    queue.on("error", () => {})
    const app = Fastify({ logger: false })
    await app.register(
        bullBoardPlugin({
            queues: [queue],
            admins: parseAdminEmails(adminEmails),
            signedInEmail: async (request) =>
                request.headers["x-test-email"] as string | undefined,
        }),
    )
    await app.ready()
    return {
        app,
        open: (email?: string) =>
            app.inject({
                method: "GET",
                url: "/admin/queues",
                headers: email ? { "x-test-email": email } : {},
            }),
        async close() {
            await app.close()
            await queue.close().catch(() => {})
            connection.disconnect()
        },
    }
}

test("only signed-in admins can open Bull Board; everyone else gets 404", async () => {
    const { open, close } = await board(" Admin@Example.com, ops@example.com ,")
    try {
        assert.equal((await open()).statusCode, 404)
        assert.equal((await open("reader@example.com")).statusCode, 404)
        const page = await open("admin@example.com")
        assert.equal(page.statusCode, 200)
        assert.match(page.headers["content-type"] as string, /text\/html/)
    } finally {
        await close()
    }
})

test("with no ADMIN_EMAILS Bull Board is hidden from everyone", async () => {
    const { open, close } = await board(undefined)
    try {
        assert.equal((await open("admin@example.com")).statusCode, 404)
    } finally {
        await close()
    }
})
