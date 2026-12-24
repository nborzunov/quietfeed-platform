import assert from "node:assert/strict"
import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { createServer } from "node:net"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { Client, Pool } from "pg"
import { StreamClient } from "./support/sseClient.js"
import {
    dockerAvailable,
    startRedisContainer,
    type RedisContainer,
} from "./support/redisContainer.js"

/*
 * Runs two real API processes against one PostgreSQL and one Redis, then kills
 * an API instance and Redis in turn. Elasticsearch is down throughout. Needs Docker and TEST_DATABASE_URL.
 */

const databaseUrl = process.env.TEST_DATABASE_URL
const skip = !databaseUrl
    ? "TEST_DATABASE_URL is not set"
    : !dockerAvailable()
      ? "Docker is not available"
      : false

const apiRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
)

type LogLine = { msg?: string; jobName?: string; jobId?: string; time?: number }

class ApiInstance {
    readonly lines: LogLine[] = []
    #process?: ChildProcess

    constructor(
        readonly name: string,
        readonly port: number,
        private readonly redisUrl: string,
        private readonly databaseUrl: string,
    ) {}

    get url() {
        return `http://127.0.0.1:${this.port}`
    }

    async start() {
        const child = spawn(
            process.execPath,
            ["--import", "tsx", "src/index.ts"],
            {
                cwd: apiRoot,
                env: {
                    PATH: process.env.PATH,
                    HOME: process.env.HOME,
                    NODE_ENV: "development",
                    DATABASE_URL: this.databaseUrl,
                    REDIS_URL: this.redisUrl,
                    HOST: "127.0.0.1",
                    PORT: String(this.port),
                    LOG_LEVEL: "debug",
                    CRAWL_EVERY_MS: "1000",
                    SESSION_SECRET:
                        "two-instance-test-secret-at-least-32-chars",
                    WEB_ORIGIN: "http://localhost:5173",
                    // Nothing listens here: search is down for the whole suite.
                    ELASTICSEARCH_URL: "http://127.0.0.1:1",
                    SEARCH_ENABLED: "true",
                },
                stdio: ["ignore", "pipe", "pipe"],
            },
        )
        this.#process = child
        let buffer = ""
        child.stdout!.on("data", (chunk: Buffer) => {
            buffer += chunk.toString()
            const parts = buffer.split("\n")
            buffer = parts.pop() ?? ""
            for (const part of parts) {
                try {
                    this.lines.push(JSON.parse(part))
                } catch {
                    // Not a log line.
                }
            }
        })
        child.stderr!.resume()
        await eventually(async () => {
            assert.ok(child.exitCode === null, `${this.name} exited`)
            const response = await fetch(`${this.url}/health`)
            assert.equal(response.status, 200)
        }, 90_000)
    }

    kill() {
        this.#process?.kill("SIGKILL")
    }

    /** Sends SIGTERM; resolves with the exit code, or "timeout" after 15 s. */
    async stop(): Promise<number | null | "timeout"> {
        const child = this.#process
        if (!child || child.exitCode !== null || child.signalCode !== null)
            return child?.exitCode ?? null
        const exited = new Promise<number | null>((resolve) =>
            child.once("exit", (code) => resolve(code)),
        )
        child.kill("SIGTERM")
        const result = await Promise.race([
            exited,
            sleep(15_000, undefined, { ref: false }).then(
                () => "timeout" as const,
            ),
        ])
        child.kill("SIGKILL")
        return result
    }

    crawlRuns(since = 0) {
        return this.lines.filter(
            (line) =>
                line.msg === "job completed" &&
                line.jobName === "crawl.run" &&
                (line.time ?? 0) >= since,
        )
    }

    signInCode(email: string): string | undefined {
        for (const line of [...this.lines].reverse()) {
            const match = line.msg?.match(/^sign-in code for (\S+): (\d+)$/)
            if (match?.[1] === email) return match[2]
        }
        return undefined
    }

    ready() {
        return fetch(`${this.url}/health/ready`).then(async (response) => ({
            status: response.status,
            body: await response.json(),
        }))
    }

    async signIn(verifier = this) {
        const email = `reader-${randomUUID()}@example.com`
        assert.equal((await this.requestCode(email)).status, 200)
        const code = await eventually(() => {
            const delivered = this.signInCode(email)
            assert.ok(delivered, "waiting for the sign-in email")
            return delivered
        })
        const verified = await fetch(`${verifier.url}/auth/sign-in/verify`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email, code }),
        })
        assert.equal(verified.status, 200)
        const cookie = verified.headers.get("set-cookie")!.split(";")[0]!
        const { id: userId } = (await verified.json()) as { id: string }
        return { cookie, userId }
    }

    requestCode(email: string) {
        return fetch(`${this.url}/auth/sign-in/request`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email }),
        })
    }
}

async function eventually<T>(
    check: () => T | Promise<T>,
    timeoutMs = 20_000,
): Promise<T> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
        try {
            return await check()
        } catch (error) {
            if (Date.now() > deadline) throw error
            await sleep(200)
        }
    }
}

/**
 * A fresh database next to TEST_DATABASE_URL, so the crawl sees no Sources
 * left by other tests and each run stays instant.
 */
async function createScratchDatabase() {
    const name = `two_instances_${randomUUID().replaceAll("-", "").slice(0, 12)}`
    const admin = new Pool({ connectionString: databaseUrl, max: 1 })
    await admin.query(`CREATE DATABASE ${name}`)
    const url = new URL(databaseUrl!)
    url.pathname = `/${name}`
    return {
        url: url.toString(),
        async query(text: string, values: unknown[]) {
            const client = new Client({ connectionString: url.toString() })
            await client.connect()
            try {
                await client.query(text, values)
            } finally {
                await client.end()
            }
        },
        async drop() {
            await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
            await admin.end()
        },
    }
}

async function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = createServer()
        server.once("error", reject)
        server.listen(0, "127.0.0.1", () => {
            const address = server.address()
            server.close(() =>
                address && typeof address === "object"
                    ? resolve(address.port)
                    : reject(new Error("No free port")),
            )
        })
    })
}

describe("two API instances sharing Redis", { skip, timeout: 240_000 }, () => {
    let redis: RedisContainer
    let first: ApiInstance
    let second: ApiInstance
    const retired: ApiInstance[] = []
    const instances = () => [first, second]

    function allCrawlRuns(since = 0) {
        return [...retired, ...instances()].flatMap((instance) =>
            instance.crawlRuns(since),
        )
    }

    function assertNoDuplicateCrawls() {
        const ids = allCrawlRuns().map((line) => line.jobId)
        assert.equal(
            new Set(ids).size,
            ids.length,
            `duplicate crawl runs: ${ids}`,
        )
    }

    let database: Awaited<ReturnType<typeof createScratchDatabase>>

    before(async () => {
        database = await createScratchDatabase()
        redis = await startRedisContainer()
        first = new ApiInstance(
            "first",
            await freePort(),
            redis.url,
            database.url,
        )
        second = new ApiInstance(
            "second",
            await freePort(),
            redis.url,
            database.url,
        )
        await Promise.all([first.start(), second.start()])
    })

    after(async () => {
        await Promise.all(instances().map((instance) => instance?.stop()))
        redis?.remove()
        await database?.drop()
    })

    test("each crawl run executes on exactly one instance", async () => {
        await eventually(() => assert.ok(allCrawlRuns().length >= 4))
        assertNoDuplicateCrawls()
    })

    test("crawls continue once, without duplicates, after an instance is killed", async () => {
        first.kill()
        const killedAt = Date.now()
        await eventually(() =>
            assert.ok(second.crawlRuns(killedAt).length >= 3),
        )
        assertNoDuplicateCrawls()

        retired.push(first)
        first = new ApiInstance("first", first.port, redis.url, database.url)
        await first.start()
    })

    test("without Redis, reading works, readiness is degraded and sign-in fails closed", async () => {
        const { cookie, userId } = await first.signIn(second)

        await redis.stop()

        for (const instance of instances()) {
            await eventually(async () => {
                assert.deepEqual(await instance.ready(), {
                    status: 200,
                    body: { ok: true, status: "degraded", redis: "down" },
                })
            })
            const refused = await instance.requestCode(
                `other-${randomUUID()}@example.com`,
            )
            assert.equal(refused.status, 503)
            const me = await fetch(`${instance.url}/auth/me`, {
                headers: { cookie },
            })
            assert.equal(me.status, 200)
            const feed = await fetch(`${instance.url}/feed?userId=${userId}`, {
                headers: { cookie },
            })
            assert.equal(feed.status, 200)
            // Live updates are refused so the client polls instead.
            const stream = await StreamClient.open(instance.url, {
                cookie,
            })
            assert.equal(stream.status, 503)
        }
    })

    test("jobs resume without duplicates once Redis returns", async () => {
        await redis.start()
        const restartedAt = Date.now()
        for (const instance of instances()) {
            await eventually(async () => {
                assert.equal((await instance.ready()).body.status, "ready")
            })
        }
        await eventually(
            () => assert.ok(allCrawlRuns(restartedAt).length >= 3),
            30_000,
        )
        assertNoDuplicateCrawls()
        assert.equal(
            (await second.requestCode(`back-${randomUUID()}@example.com`))
                .status,
            200,
        )
    })

    test("without Elasticsearch, only global search fails", async () => {
        const { cookie, userId } = await first.signIn()
        const link = "https://workshop.example/feed"
        await database.query(
            `insert into sources (rss_link, title, last_fetch_at)
             values ($1, 'Workshop', now())`,
            [link],
        )
        await database.query(
            `insert into posts (id, rss_link, title, link, content, content_snippet, summary)
             values ('battery', $1, 'A battery that lasts', $1, '', '', ''),
                    ('kiln', $1, 'A slow kiln', $1, '', '', '')`,
            [link],
        )
        await database.query(
            "insert into subscriptions (user_id, rss_link) values ($1, $2)",
            [userId, link],
        )

        const search = await fetch(`${first.url}/search/posts`, {
            method: "POST",
            headers: { cookie, "content-type": "application/json" },
            body: JSON.stringify({ q: "battery" }),
        })
        assert.equal(search.status, 503)
        assert.deepEqual(await search.json(), { error: "search-unavailable" })

        assert.deepEqual(await first.ready(), {
            status: 200,
            body: { ok: true, status: "ready", redis: "up" },
        })
        const query = new URLSearchParams({
            userId,
            list: "subscription",
            rssLink: link,
            search: "batt",
        })
        const filtered = await fetch(`${first.url}/feed/posts?${query}`, {
            headers: { cookie },
        })
        assert.equal(filtered.status, 200)
        assert.match(await filtered.text(), /A battery that lasts/)
    })

    test("an instance shuts down cleanly on SIGTERM, ending its event streams", async () => {
        const { cookie } = await second.signIn()
        const stream = await StreamClient.open(second.url, { cookie })
        assert.equal(stream.status, 200)
        assert.equal(await second.stop(), 0)
        await eventually(() => assert.equal(stream.ended, true))
    })
})
