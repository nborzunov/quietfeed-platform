import assert from "node:assert/strict"
import { once } from "node:events"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { Writable } from "node:stream"
import { test, type TestContext } from "node:test"
import cookie from "@fastify/cookie"
import {
    serializerCompiler,
    validatorCompiler,
} from "@fastify/type-provider-zod"
import Fastify from "fastify"
import {
    SearchUnavailable,
    type PostSearchIndex,
} from "../domain/search/postSearchIndex.js"
import { Post } from "../domain/posts/post.js"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { startErrorTracking } from "../infrastructure/observability/errorTracking.js"
import { ElasticsearchClient } from "../infrastructure/search/elasticsearchClient.js"
import { ElasticsearchPostIndex } from "../infrastructure/search/elasticsearchPostIndex.js"
import { featuresOff } from "../test/support/featuresOff.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import { registerErrorHandling } from "./errors.js"
import { searchRoutes } from "./search.js"

const FEED = "https://a.example/feed"
const now = new Date("2026-12-24T10:00:00Z")
/** Must never leave the request: not into a log, an error or a report. */
const SECRET = "xylophonist"

const oneHit: PostSearchIndex = {
    async search() {
        return {
            hits: [{ postId: "p1", excerpt: [] }],
            total: 1,
            next: null,
        }
    },
}

/** The search route with everything it logs and reports, on the given index. */
async function start(
    t: TestContext,
    index: PostSearchIndex,
    requestsPerMinute?: number,
) {
    const storage = await testStorage({
        users: [testUser("anna"), testUser("boris")],
        sources: [new Source({ rssLink: FEED, lastFetchAt: now })],
        posts: [
            new Post({
                id: "p1",
                rssLink: FEED,
                title: "Found",
                link: "https://a.example/p1",
                content: "",
                contentSnippet: "",
                summary: "",
            }),
        ],
        subscriptions: ["anna", "boris"].map(
            (userId) => new Subscription({ userId, rssLink: FEED }),
        ),
    })
    const reports: string[] = []
    const sentry = createServer(async (request, response) => {
        const chunks: Buffer[] = []
        for await (const chunk of request) chunks.push(chunk as Buffer)
        reports.push(Buffer.concat(chunks).toString())
        response.end()
    }).listen(0, "127.0.0.1")
    await once(sentry, "listening")
    t.after(() => sentry.close())
    const tracking = await startErrorTracking({
        SENTRY_DSN: `http://test@127.0.0.1:${(sentry.address() as AddressInfo).port}/1`,
        SENTRY_ENVIRONMENT: "test",
        SENTRY_RELEASE: "test",
    })
    const lines: string[] = []
    const app = Fastify({
        logger: {
            level: "trace",
            stream: new Writable({
                write(chunk, _encoding, done) {
                    lines.push(String(chunk))
                    done()
                },
            }),
        },
    })
    t.after(() => app.close())
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    registerErrorHandling(app)
    tracking!.registerRequests(app)
    await app.register(cookie)
    await app.register(
        searchRoutes({
            deps: { ...featuresOff, ...storage, index },
            sessionUserId: async (token) => token,
            requestsPerMinute,
        }),
    )
    return {
        lines,
        listen: () => app.listen({ port: 0, host: "127.0.0.1" }),
        async reports() {
            await tracking!.flush()
            return reports
        },
        search: (reader: string | undefined, body: object = { q: SECRET }) =>
            app.inject({
                method: "POST",
                url: "/search/posts",
                headers: reader ? { cookie: `session=${reader}` } : {},
                payload: body,
            }),
    }
}

test("a search needs a session, and says nothing about another reader (AC16)", async (t) => {
    const api = await start(t, oneHit)
    const refused = await api.search(undefined)
    assert.equal(refused.statusCode, 401)
    assert.deepEqual(refused.json(), { error: "signed-out" })
    const found = await api.search("anna")
    assert.equal(found.statusCode, 200)
    assert.equal(found.headers["cache-control"], "no-store")
})

test("a search the contract doesn't allow is refused", async (t) => {
    const api = await start(t, oneHit)
    for (const body of [
        {},
        { q: "a".repeat(501) },
        { q: "a", kind: "books" },
        { q: "a", order: "random" },
        { q: "a", limit: 0 },
        { q: "a", limit: 51 },
    ]) {
        const refused = await api.search("anna", body)
        assert.equal(refused.statusCode, 400, JSON.stringify(body))
        assert.deepEqual(refused.json(), { error: "invalid-request" })
    }
})

test("an outage answers 503 with its own code and is not reported as a fault (AC16)", async (t) => {
    const api = await start(t, {
        async search() {
            throw new SearchUnavailable("Elasticsearch can't be reached")
        },
    })
    const down = await api.search("anna")
    assert.equal(down.statusCode, 503)
    assert.deepEqual(down.json(), { error: "search-unavailable" })
    assert.ok(down.headers["retry-after"])
    assert.deepEqual(await api.reports(), [])
})

test("nothing to look for, or nobody to look for it, never asks the index", async (t) => {
    const api = await start(t, {
        async search() {
            throw new Error("asked")
        },
    })
    for (const q of ["", "  ", "-word", '""']) {
        const empty = await api.search("anna", { q })
        assert.deepEqual(empty.json(), {
            ok: true,
            results: [],
            nextCursor: null,
            count: 0,
            approximate: false,
        })
    }
    const elsewhere = await api.search("anna", {
        q: "word",
        source: "https://unfollowed.example/feed",
    })
    assert.equal(elsewhere.json().count, 0)
})

test("each reader has their own limit", async (t) => {
    const api = await start(t, oneHit, 2)
    assert.equal((await api.search("anna")).statusCode, 200)
    assert.equal((await api.search("anna")).statusCode, 200)
    const limited = await api.search("anna")
    assert.equal(limited.statusCode, 429)
    assert.deepEqual(limited.json(), { error: "rate-limited" })
    assert.equal((await api.search("boris")).statusCode, 200)
})

test("a search the reader gave up on stops in the index too, and is no failure", async (t) => {
    let started!: () => void
    const asked = new Promise<void>((resolve) => (started = resolve))
    let stopped!: () => void
    const ended = new Promise<void>((resolve) => (stopped = resolve))
    const server = createServer((request, response) => {
        request.resume()
        started()
        response.on("close", stopped)
    }).listen(0, "127.0.0.1")
    await once(server, "listening")
    t.after(() => {
        server.closeAllConnections()
        server.close()
    })
    const { port } = server.address() as AddressInfo
    const api = await start(
        t,
        new ElasticsearchPostIndex(
            new ElasticsearchClient({ url: `http://127.0.0.1:${port}` }),
        ),
    )
    const reader = new AbortController()
    const search = fetch(`${await api.listen()}/search/posts`, {
        method: "POST",
        headers: {
            cookie: "session=anna",
            "content-type": "application/json",
        },
        body: JSON.stringify({ q: SECRET }),
        signal: reader.signal,
    })
    await asked
    reader.abort()
    await assert.rejects(search, { name: "AbortError" })
    // Well before the 3 seconds a search may take.
    const outcome = await Promise.race([
        ended.then(() => "stopped"),
        new Promise((resolve) => setTimeout(resolve, 1_500, "still running")),
    ])
    assert.equal(outcome, "stopped")
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.ok(!api.lines.some((line) => line.includes("search failed")))
})

/** An Elasticsearch that answers every request the same way. */
async function answering(t: TestContext, status: number, body: string) {
    const server = createServer(async (request, response) => {
        for await (const _ of request);
        response.writeHead(status, { "content-type": "application/json" })
        response.end(body)
    }).listen(0, "127.0.0.1")
    await once(server, "listening")
    t.after(() => server.close())
    const { port } = server.address() as AddressInfo
    return new ElasticsearchPostIndex(
        new ElasticsearchClient({ url: `http://127.0.0.1:${port}` }),
    )
}

test("what a reader searched for is in no log line and no report (AC17)", async (t) => {
    const quoting = JSON.stringify({
        error: { type: "parsing_exception", reason: `bad query [${SECRET}]` },
    })
    const gone = new ElasticsearchPostIndex(
        new ElasticsearchClient({ url: "http://127.0.0.1:1" }),
    )
    for (const [index, status] of [
        [oneHit, 200],
        [gone, 503],
        // Its own overload, a missing index, and a request it can't read.
        [await answering(t, 429, quoting), 503],
        [await answering(t, 404, quoting), 503],
        [await answering(t, 400, quoting), 500],
        [await answering(t, 200, `<p>${SECRET}</p>`), 503],
    ] as const) {
        const api = await start(t, index)
        assert.equal((await api.search("anna")).statusCode, status)
        await api.search("anna", { q: SECRET, limit: 99 })
        const said = [...api.lines, ...(await api.reports())].join("\n")
        assert.ok(api.lines.length > 0)
        assert.ok(!said.includes(SECRET), said)
    }
})
