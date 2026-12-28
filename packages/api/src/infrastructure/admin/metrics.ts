import { createHash, timingSafeEqual } from "node:crypto"
import { count, inArray } from "drizzle-orm"
import type { FastifyInstance } from "fastify"
import type { SearchBacklog } from "../../application/search/searchChangeRepository.js"
import {
    REFRESHES_COUNTED_OVER_MS,
    type PlatformGroup,
    type RefreshResultName,
} from "../../domain/sources/platformHealth.js"
import type { RefreshCount } from "../../domain/sources/platformHealthRepository.js"
import { FAILURE_REASONS } from "../../domain/sources/refreshPolicy.js"
import { PLATFORM_NAMES } from "../../domain/sources/sourceLink.js"
import { emailDeliveries } from "../db/schema.js"
import type { QueueName } from "../../domain/events/catalog.js"

const EMAIL_STATUSES = ["pending", "sending", "failed"] as const
type EmailStatus = (typeof EMAIL_STATUSES)[number]

const PLATFORMS: readonly PlatformGroup[] = [...PLATFORM_NAMES, "rss"]
const RESULTS: readonly RefreshResultName[] = ["worked", ...FAILURE_REASONS]

export interface QueueMetrics {
    redisUp: boolean
    /** Absent when Redis cannot be read. */
    deadLetter?: Record<QueueName, number>
    email?: Record<EmailStatus, number>
    search?: SearchBacklog
    /** Refreshes of the last day (`REFRESHES_COUNTED_OVER_MS`). */
    refreshes?: readonly RefreshCount[]
}

/** Renders metrics in the Prometheus text exposition format. */
export function prometheusMetrics(metrics: QueueMetrics): string {
    const lines = [
        "# HELP media_crawler_redis_up Whether this instance can reach Redis.",
        "# TYPE media_crawler_redis_up gauge",
        `media_crawler_redis_up ${metrics.redisUp ? 1 : 0}`,
    ]
    if (metrics.deadLetter) {
        lines.push(
            "# HELP media_crawler_dead_letter_jobs Jobs that failed every attempt and wait for inspection.",
            "# TYPE media_crawler_dead_letter_jobs gauge",
            ...Object.entries(metrics.deadLetter).map(
                ([queue, count]) =>
                    `media_crawler_dead_letter_jobs{queue="${queue}"} ${count}`,
            ),
        )
    }
    if (metrics.email) {
        lines.push(
            "# HELP media_crawler_email_deliveries Email deliveries in each operational state.",
            "# TYPE media_crawler_email_deliveries gauge",
            ...Object.entries(metrics.email).map(
                ([status, count]) =>
                    `media_crawler_email_deliveries{status="${status}"} ${count}`,
            ),
        )
    }
    if (metrics.search) {
        const { waiting, rejected, oldestSeconds } = metrics.search
        lines.push(
            "# HELP media_crawler_search_changes Posts the search index has to catch up with, or refused.",
            "# TYPE media_crawler_search_changes gauge",
            `media_crawler_search_changes{state="waiting"} ${waiting}`,
            `media_crawler_search_changes{state="rejected"} ${rejected}`,
            "# HELP media_crawler_search_oldest_change_seconds How long the oldest waiting change has waited.",
            "# TYPE media_crawler_search_oldest_change_seconds gauge",
            `media_crawler_search_oldest_change_seconds ${oldestSeconds}`,
        )
    }
    const { refreshes } = metrics
    if (refreshes)
        lines.push(
            "# HELP media_crawler_source_refreshes Refreshes of each platform's Sources in the last 24 hours, by how they ended.",
            "# TYPE media_crawler_source_refreshes gauge",
            ...PLATFORMS.flatMap((platform) =>
                RESULTS.map((result) => {
                    const counted = refreshes.find(
                        (count) =>
                            count.platform === platform &&
                            count.result === result,
                    )
                    return `media_crawler_source_refreshes{platform="${platform}",result="${result}"} ${counted?.refreshes ?? 0}`
                }),
            ),
        )
    return `${lines.join("\n")}\n`
}

function hash(value: string) {
    return createHash("sha256").update(value).digest()
}

export function registerMetrics(
    app: FastifyInstance,
    token: string | undefined,
) {
    if (!token) return
    const expected = hash(`Bearer ${token}`)
    app.get("/metrics", { schema: { hide: true } }, async (request, reply) => {
        reply.header("cache-control", "no-store")
        if (
            !timingSafeEqual(
                hash(request.headers.authorization ?? ""),
                expected,
            )
        ) {
            return reply.callNotFound()
        }
        const [redisUp, email, search, refreshes] = await Promise.all([
            app.redis.checkRedisHealth(),
            deliveryCounts(app).catch(() => undefined),
            app.repositories.searchChanges.backlog().catch(() => undefined),
            app.repositories.platformHealth
                .countsSince(new Date(Date.now() - REFRESHES_COUNTED_OVER_MS))
                .catch(() => undefined),
        ])
        const deadLetter = redisUp
            ? await app.jobs.deadLetterCounts().catch(() => undefined)
            : undefined
        return reply.header("content-type", "text/plain; version=0.0.4").send(
            prometheusMetrics({
                redisUp,
                deadLetter,
                email,
                search,
                refreshes,
            }),
        )
    })
}

async function deliveryCounts(app: FastifyInstance) {
    const rows = await app.db
        .select({ status: emailDeliveries.status, total: count() })
        .from(emailDeliveries)
        .where(inArray(emailDeliveries.status, EMAIL_STATUSES))
        .groupBy(emailDeliveries.status)
    const totals = { pending: 0, sending: 0, failed: 0 }
    for (const { status, total } of rows) {
        const name = EMAIL_STATUSES.find((candidate) => candidate === status)
        if (name) totals[name] = total
    }
    return totals
}
