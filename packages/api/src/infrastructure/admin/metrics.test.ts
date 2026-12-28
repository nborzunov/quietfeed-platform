import assert from "node:assert/strict"
import test from "node:test"
import Fastify from "fastify"
import { registerMetrics, prometheusMetrics } from "./metrics.js"

test("metrics are hidden without a configured token or matching bearer authorization", async (t) => {
    const token = "metrics-fixture-token-not-used-in-production"
    for (const configured of [undefined, token]) {
        const app = Fastify()
        t.after(() => app.close())
        registerMetrics(app, configured)
        for (const headers of [{}, { authorization: `Bearer ${token}x` }]) {
            assert.equal(
                (await app.inject({ url: "/metrics", headers })).statusCode,
                404,
            )
        }
    }
})

test("metrics distinguish zero counts from unavailable data", () => {
    const metrics = prometheusMetrics({
        redisUp: false,
        email: { pending: 2, sending: 0, failed: 1 },
        search: { waiting: 3, rejected: 1, oldestSeconds: 12.5 },
    })
    assert.match(metrics, /media_crawler_redis_up 0\n/)
    assert.doesNotMatch(metrics, /media_crawler_dead_letter_jobs/)
    assert.match(
        metrics,
        /media_crawler_email_deliveries\{status="pending"\} 2\n/,
    )
    assert.match(
        metrics,
        /media_crawler_email_deliveries\{status="sending"\} 0\n/,
    )
    assert.match(
        metrics,
        /media_crawler_email_deliveries\{status="failed"\} 1\n/,
    )
    assert.match(metrics, /media_crawler_search_changes\{state="waiting"\} 3\n/)
    assert.match(
        metrics,
        /media_crawler_search_changes\{state="rejected"\} 1\n/,
    )
    assert.match(metrics, /media_crawler_search_oldest_change_seconds 12\.5\n/)
    assert.doesNotMatch(
        prometheusMetrics({ redisUp: false }),
        /media_crawler_(email_deliveries|search)/,
    )
})

test("metrics count each platform's refreshes by how they ended", () => {
    const metrics = prometheusMetrics({
        redisUp: true,
        refreshes: [
            { platform: "telegram", result: "worked", refreshes: 7 },
            { platform: "telegram", result: "blocked", refreshes: 2 },
        ],
    })
    const line = (platform: string, result: string, count: number) =>
        `media_crawler_source_refreshes{platform="${platform}",result="${result}"} ${count}\n`
    assert.ok(metrics.includes(line("telegram", "worked", 7)))
    assert.ok(metrics.includes(line("telegram", "blocked", 2)))
    assert.ok(metrics.includes(line("rss", "unreadable", 0)))
    assert.doesNotMatch(
        prometheusMetrics({ redisUp: true }),
        /source_refreshes/,
    )
})
