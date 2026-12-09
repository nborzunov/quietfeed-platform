import assert from "node:assert/strict"
import { once } from "node:events"
import { createServer } from "node:http"
import test from "node:test"
import { gunzipSync } from "node:zlib"
import Fastify from "fastify"
import { registerErrorHandling } from "../../api/errors.js"
import { startErrorTracking } from "./errorTracking.js"

test("Sentry is disabled with an empty DSN", async () => {
    assert.equal(await startErrorTracking({ SENTRY_DSN: " " }), undefined)
})

test("reports thrown and explicit 5xx responses and job failures without sending request or job data", async (t) => {
    const envelopes: string[] = []
    const server = createServer(async (req, res) => {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const body = Buffer.concat(chunks)
        envelopes.push(
            (req.headers["content-encoding"] === "gzip"
                ? gunzipSync(body)
                : body
            ).toString(),
        )
        res.end()
    }).listen(0, "127.0.0.1")
    t.after(() => server.close())
    await once(server, "listening")
    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const tracking = await startErrorTracking({
        SENTRY_DSN: `http://test@127.0.0.1:${address.port}/1`,
        SENTRY_ENVIRONMENT: "test",
        SENTRY_RELEASE: "test-sha",
    })
    assert.ok(tracking)

    const app = Fastify()
    t.after(() => app.close())
    registerErrorHandling(app)
    tracking.registerRequests(app)
    app.get("/failure/:id", async () => {
        throw new Error("reader@example.com sign-in code 496021")
    })
    app.get("/health/ready", async (_request, reply) => reply.code(503).send())
    app.get("/invalid", async (_request, reply) => reply.code(400).send())

    assert.equal(
        (
            await app.inject({
                url: "/failure/private-id?token=private-token",
                headers: { cookie: "session=private-cookie" },
            })
        ).statusCode,
        500,
    )
    assert.equal((await app.inject("/health/ready")).statusCode, 503)
    assert.equal((await app.inject("/invalid")).statusCode, 400)
    tracking.capture(new Error("job data private-job"), "job_dead_lettered", {
        job: "email.deliver",
    })
    assert.ok(await tracking.flush())

    assert.equal(envelopes.length, 3)
    const all = envelopes.join("\n")
    for (const value of ["reader@example.com", "496021", "private-"])
        assert.ok(!all.includes(value))
    for (const value of [
        "request_5xx",
        "/failure/:id",
        "health/ready",
        "job_dead_lettered",
        "email.deliver",
        "test-sha",
    ]) {
        assert.ok(all.includes(value), value)
    }
})
