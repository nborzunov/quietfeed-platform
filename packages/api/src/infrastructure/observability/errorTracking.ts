import type { FastifyInstance } from "fastify"
import { JOB_QUEUES } from "../queue/jobs.js"
import type { Config } from "../config/configPlugin.js"
import { scrubEvent, type FailureSignal } from "./scrubEvent.js"

/** Undefined when no `SENTRY_DSN` is set. */
export type ErrorTracking = Awaited<ReturnType<typeof startErrorTracking>>

export async function startErrorTracking(
    config: Pick<
        Config,
        "SENTRY_DSN" | "SENTRY_ENVIRONMENT" | "SENTRY_RELEASE" | "NODE_ENV"
    >,
) {
    const dsn = config.SENTRY_DSN?.trim()
    if (!dsn) return
    const sentry = await import("@sentry/node")
    const routes = new Set<string>()
    const jobs = new Set(Object.keys(JOB_QUEUES))

    sentry.init({
        dsn,
        environment:
            config.SENTRY_ENVIRONMENT || config.NODE_ENV || "development",
        release:
            config.SENTRY_RELEASE ||
            process.env.RAILWAY_GIT_COMMIT_SHA ||
            "unknown",
        defaultIntegrations: false,
        sendClientReports: false,
        beforeSend: (event) => scrubEvent(event, routes, jobs),
    })

    function capture(
        error: unknown,
        signal: FailureSignal,
        tags?: {
            route?: string
            status?: number
            job?: string
            platform?: string
        },
    ) {
        // Observability must never change how a request or a job completes.
        try {
            sentry.captureException(error, { tags: { signal, ...tags } })
        } catch {
            // A thrown value can itself fail inspection.
        }
    }

    return {
        capture,
        flush: () => sentry.flush(2_000),
        registerRequests(app: FastifyInstance) {
            const errors = new WeakMap<object, unknown>()
            app.addHook("onRoute", ({ url }) => {
                routes.add(url)
            })
            app.addHook("onError", async (request, _reply, error) => {
                errors.set(request, error)
            })
            app.addHook("onResponse", async (request, reply) => {
                if (reply.statusCode < 500 || request.isKnownOutage) return
                capture(
                    errors.get(request) ?? new Error("Request failed"),
                    "request_5xx",
                    {
                        route: request.routeOptions.url,
                        status: reply.statusCode,
                    },
                )
            })
        },
    }
}
