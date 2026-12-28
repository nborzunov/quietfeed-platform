import type { ErrorEvent } from "@sentry/node"
import { PLATFORM_GROUPS } from "../../domain/sources/platformHealth.js"

const signals = [
    "request_5xx",
    "job_attempt_failed",
    "job_dead_lettered",
    "email_delivery_failed",
    "search_index_unavailable",
    "search_index_behind",
    "search_index_outdated",
    "platform_failing",
    "process_startup_failed",
    "unhandled_error",
] as const

export type FailureSignal = (typeof signals)[number]

/** Rebuild the payload from an allowlist. Secrets can occur in any free-form field. */
export function scrubEvent(
    event: ErrorEvent,
    routes: ReadonlySet<string> = new Set(),
    jobs: ReadonlySet<string> = new Set(),
): ErrorEvent {
    const candidate = event.tags?.signal
    const signal =
        signals.find((value) => value === candidate) ?? "unhandled_error"
    const route = event.tags?.route
    const job = event.tags?.job
    const status = event.tags?.status
    const platform = PLATFORM_GROUPS.find(
        (group) => group === event.tags?.platform,
    )
    const tags = {
        signal,
        ...(typeof route === "string" && routes.has(route) ? { route } : {}),
        ...(typeof job === "string" && jobs.has(job) ? { job } : {}),
        ...(typeof status === "number" &&
        Number.isInteger(status) &&
        status >= 500 &&
        status <= 599
            ? { status }
            : {}),
        ...(platform ? { platform } : {}),
    }
    const original = event.exception?.values?.at(-1)
    const frames = original?.stacktrace?.frames
        ?.slice(-10)
        .map(({ lineno, colno }) => ({
            lineno: Number.isSafeInteger(lineno) ? lineno : undefined,
            colno: Number.isSafeInteger(colno) ? colno : undefined,
        }))
    return {
        type: undefined,
        event_id: event.event_id,
        timestamp: event.timestamp,
        release: event.release,
        environment: event.environment,
        platform: "javascript",
        level: "error",
        tags,
        exception: {
            values: [
                {
                    type: "Error",
                    value: signal,
                    stacktrace: frames?.length ? { frames } : undefined,
                },
            ],
        },
        fingerprint: [
            signal,
            String(tags.route ?? tags.job ?? tags.platform ?? ""),
            String(tags.status ?? ""),
            ...(signal === "unhandled_error" ||
            signal === "process_startup_failed"
                ? (frames ?? []).map(
                      ({ lineno, colno }) => `${lineno ?? 0}:${colno ?? 0}`,
                  )
                : []),
        ],
    }
}
