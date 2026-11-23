import type { QueueName } from "../../domain/events/catalog.js"

export interface QueueMetrics {
    redisUp: boolean
    /** Absent when Redis cannot be read. */
    deadLetter?: Record<QueueName, number>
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
    return `${lines.join("\n")}\n`
}
