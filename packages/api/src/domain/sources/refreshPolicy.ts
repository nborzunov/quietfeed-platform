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
    completed(at: number) {
        return new RefreshPolicy({ ...this.state, completedAt: at })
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
    succeeded(now: Date, discovered: boolean, mode: RefreshMode) {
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
            retryAt: undefined,
            removed: false,
            dueAt:
                discovered || mode === "automatic" || !this.state.dueAt
                    ? now.getTime() + intervals[emptyCount]! * 60000
                    : this.state.dueAt,
        })
    }
    failed(
        now: Date,
        error: string,
        retryAt?: number,
        removed = false,
        mode: RefreshMode = "automatic",
    ) {
        const failures = (this.state.failures ?? 0) + 1
        return new RefreshPolicy({
            ...this.state,
            failures,
            automaticFailures:
                (this.state.automaticFailures ?? 0) +
                (mode === "automatic" ? 1 : 0),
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
                this.state.error ? (this.state.dueAt ?? 0) : 0,
            ),
        })
    }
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
}
