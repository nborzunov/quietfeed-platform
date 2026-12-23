export type RefreshMode = "automatic" | "manual" | "preview"
export type RefreshState = {
    dueAt?: number
    attemptAt?: number
    completedAt?: number
    retryAt?: number
    removed?: boolean
    manualAt?: number
    emptyCount?: number
    failures?: number
    /** Automatic refreshes that failed in a row; reaching the limit stops them. */
    automaticFailures?: number
    error?: string
    resetDay?: string
    /** Where polls read on to catch up; only the Source's platform reads it. */
    unfinished?: string
}
/**
 * After this many automatic refreshes in a row fail, about three days with
 * the backoff below, a Source is unreachable: only a reader's refresh tries
 * it again (owner decision, #99).
 */
export const UNREACHABLE_AFTER_FAILURES = 14
const intervals = [15, 30, 60, 120, 240, 480, 720]
export class RefreshPolicy {
    constructor(readonly state: RefreshState = {}) {}
    /** It kept failing, so the app no longer tries it on its own. */
    get unreachable(): boolean {
        return (this.state.automaticFailures ?? 0) >= UNREACHABLE_AFTER_FAILURES
    }
    /** The platform asked for a wait that is not over. */
    waiting(now: Date): boolean {
        return now.getTime() < (this.state.retryAt ?? 0)
    }
    completed(at: number) {
        return new RefreshPolicy({ ...this.state, completedAt: at })
    }
    /** Whether polls still have Posts to catch up on. */
    get catchingUp(): boolean {
        return this.state.unfinished !== undefined
    }
    continuing(unfinished: string | undefined) {
        return new RefreshPolicy({ ...this.state, unfinished })
    }
    canAttempt(now: Date, mode: RefreshMode) {
        return mode === "automatic"
            ? !this.unreachable && now.getTime() >= (this.state.dueAt ?? 0)
            : now.getTime() >=
                  Math.max(
                      (this.state.manualAt ?? -Infinity) + 300000,
                      this.state.retryAt ?? 0,
                  )
    }
    attempt(now: Date, mode: RefreshMode) {
        return new RefreshPolicy({
            ...this.state,
            attemptAt: now.getTime(),
            ...(mode === "automatic" ? { dueAt: now.getTime() + 900000 } : {}),
            ...(mode !== "automatic" ? { manualAt: now.getTime() } : {}),
        })
    }
    /** `retryAt`: the platform answered, but asked for a wait until then. */
    succeeded(
        now: Date,
        discovered: boolean,
        mode: RefreshMode,
        retryAt?: number,
    ) {
        const emptyCount = discovered
            ? 0
            : mode === "automatic"
              ? Math.min(6, (this.state.emptyCount ?? 0) + 1)
              : (this.state.emptyCount ?? 0)
        return new RefreshPolicy({
            ...this.state,
            resetDay:
                discovered || !this.state.resetDay
                    ? this.dailyReset(now, 0).state.resetDay
                    : this.state.resetDay,
            emptyCount,
            failures: 0,
            automaticFailures: 0,
            error: undefined,
            retryAt,
            removed: false,
            dueAt: Math.max(
                retryAt ?? 0,
                discovered || mode === "automatic" || !this.state.dueAt
                    ? now.getTime() + intervals[emptyCount]! * 60000
                    : this.state.dueAt,
            ),
        })
    }
    /** `counts`: the failure is the Source's own (see `FailureFault`). */
    failed(
        now: Date,
        error: string,
        retryAt?: number,
        removed = false,
        mode: RefreshMode = "automatic",
        counts = true,
    ) {
        const failures = (this.state.failures ?? 0) + 1
        return new RefreshPolicy({
            ...this.state,
            failures,
            automaticFailures:
                (this.state.automaticFailures ?? 0) +
                (mode === "automatic" && counts ? 1 : 0),
            error,
            retryAt,
            removed,
            dueAt: Math.max(
                retryAt ?? 0,
                now.getTime() +
                    Math.min(720, 5 * 2 ** Math.min(failures - 1, 8)) * 60000,
            ),
        })
    }
    dailyReset(now: Date, staggerMs: number) {
        const boundary = new Date(now)
        boundary.setHours(8, 0, 0, 0)
        if (now < boundary) boundary.setDate(boundary.getDate() - 1)
        const resetDay = boundary.toISOString()
        if (this.state.resetDay === resetDay) return this
        return new RefreshPolicy({
            ...this.state,
            resetDay,
            emptyCount: 0,
            dueAt: Math.max(
                boundary.getTime() + staggerMs,
                this.state.retryAt ?? 0,
                this.state.error ? (this.state.dueAt ?? 0) : 0,
            ),
        })
    }
}

/**
 * Whose fault a failure is, which decides whether it counts towards
 * unreachable (owner decision, #99):
 * - `source`: the Source answered, with an error or something unreadable;
 * - `ours`: our key, quota, configuration, storage or request rate; never
 *   counts;
 * - `unclear`: no answer. It counts only while other Sources are reached,
 *   because when nothing answers, our own network is the likely cause.
 */
export type FailureFault = "source" | "ours" | "unclear"

/**
 * For older Posts, which few failures stop: another Source must have been
 * reached this recently for a missing answer to count, because one reached
 * earlier may be from before an outage of ours began.
 */
export const REACHED_WITHIN_MS = 60 * 60 * 1000

/** A failure of our own storage or queue while handling a Source. */
export class OwnFailure extends Error {
    readonly fault = "ours"
    constructor(cause: unknown) {
        super(cause instanceof Error ? cause.message : String(cause), { cause })
    }
}

/** Runs our own storage and queue work, whose failures are ours. */
export async function ownWork<T>(work: () => Promise<T>): Promise<T> {
    try {
        return await work()
    } catch (error) {
        throw new OwnFailure(error)
    }
}

/** The fault an error states itself; `unclear` when it states none. */
export function faultOf(error: unknown): FailureFault {
    const fault =
        error instanceof Error && "fault" in error ? error.fault : undefined
    return fault === "source" || fault === "ours" ? fault : "unclear"
}

/** The fault of a platform API's answer to a request made with our key. */
export function apiFault(status: number): FailureFault {
    if (status === 0) return "unclear"
    return [400, 401, 403, 429].includes(status) ? "ours" : "source"
}

export class SourceUnavailable extends Error {
    constructor(
        message: string,
        readonly retryAt?: number,
        readonly removed = false,
        /** The provider's HTTP status, when it answered with one. */
        readonly status?: number,
    ) {
        super(message)
    }
    get fault(): FailureFault {
        if (this.status === 429) return "ours"
        return this.status ? "source" : "unclear"
    }
}
