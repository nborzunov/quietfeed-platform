import type { CheckPace } from "./audience.js"

export type RefreshMode = "automatic" | "manual" | "preview"
/** What a site gave to ask it "only if this changed" with. */
export type Validator = { url: string; etag?: string; lastModified?: string }

/** The last whole answer of a Source, to tell whether the next one is new. */
export type LastAnswer = {
    fingerprint: string
    readAt: number
    validators?: Validator[]
    /** The `ANSWER_READING` it was read with. */
    reading?: number
}

/**
 * Raised when the app learns to read more of an answer, so that each Source's
 * next check reads the whole answer again, even one that did not change.
 * 1: podcasts in RSS feeds (#157).
 */
export const ANSWER_READING = 1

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
    /** Left out while regular. */
    pace?: Exclude<CheckPace, "regular">
    lastAnswer?: LastAnswer
    /**
     * The platform tells us about new Posts until then (`NoticeLease`), so
     * checks are only the safety net.
     */
    noticesUntil?: number
}
/**
 * After this many automatic refreshes in a row fail, about three days with
 * the backoff below, a Source is unreachable: only a reader's refresh tries
 * it again (owner decision, #99).
 */
export const UNREACHABLE_AFTER_FAILURES = 14
const intervals = [15, 30, 60, 120, 240, 480, 720]
/** Minutes between checks that find nothing, at most (owner decision, #134). */
const LONGEST_INTERVAL = { popular: 60, regular: 720, idle: 1440 }
/** Minutes between checks of a Source whose platform sends Notices (#138). */
const NOTICED_INTERVAL = 1440
/** Notices that come within this time of a check share the next one. */
const NOTICE_REST_MS = 5 * 60 * 1000
/** A Notice counts as due this long ago, so it goes ahead when checks are behind. */
const NOTICE_AHEAD_MS = 60 * 60 * 1000
const WHOLE_ANSWER_EVERY_MS = 24 * 60 * 60 * 1000
/** A Source checked within this time is fresh enough for a reader who opens the app. */
const CHECKED_LATELY_MS = 60 * 60 * 1000
/** The longest wait we accept: a mistaken one must not stop a Source, or a site, for good. */
export const LONGEST_WAIT_MS = 24 * 60 * 60 * 1000
/** A platform that refuses us without saying for how long is left alone this long. */
const UNSTATED_WAIT_MS = 5 * 60 * 1000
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
    /** How often to check from the next result on. */
    paced(pace: CheckPace) {
        return new RefreshPolicy({
            ...this.state,
            pace: pace === "regular" ? undefined : pace,
        })
    }
    /** Until when the platform tells us about new Posts; undefined when it doesn't. */
    announcedUntil(until: Date | undefined) {
        return new RefreshPolicy({
            ...this.state,
            noticesUntil: until?.getTime(),
        })
    }
    /** The Source's site asked for a wait, which holds this Source too. */
    held(until: Date) {
        return new RefreshPolicy({
            ...this.state,
            retryAt: Math.max(this.state.retryAt ?? 0, until.getTime()),
        })
    }
    /** The daily reset does not wake a Source whose pace is once a day. */
    get #resetsDaily() {
        return (
            this.state.pace !== "idle" && this.state.noticesUntil === undefined
        )
    }
    #interval(emptyCount: number, now: Date) {
        const { noticesUntil } = this.state
        // At the lease's end at the latest: from there on it is polled again.
        if (noticesUntil !== undefined)
            return Math.max(
                intervals[0]! * 60000,
                Math.min(
                    NOTICED_INTERVAL * 60000,
                    noticesUntil - now.getTime(),
                ),
            )
        const pace = this.state.pace ?? "regular"
        const minutes =
            pace === "idle"
                ? LONGEST_INTERVAL.idle
                : Math.min(intervals[emptyCount]!, LONGEST_INTERVAL[pace])
        return minutes * 60000
    }
    /**
     * When the app checks the Source next on its own; undefined once it is
     * unreachable. The daily reset makes a Source due before its backoff ends;
     * `spreadMs` is this Source's place among the others it does that to.
     */
    nextCheckAt(spreadMs = 0): number | undefined {
        if (this.unreachable) return undefined
        const { dueAt = 0, retryAt = 0, error, resetDay } = this.state
        if (error || !resetDay || !this.#resetsDaily)
            return Math.max(dueAt, retryAt)
        const nextReset = new Date(resetDay)
        nextReset.setDate(nextReset.getDate() + 1)
        return Math.max(
            retryAt,
            Math.min(dueAt, nextReset.getTime() + spreadMs),
        )
    }
    /**
     * Whether a reader who opens the app makes the Source due: it was not
     * checked for an hour, and is only waiting for its turn, not after a
     * failure or because the platform asked.
     */
    dueForReader(now: Date): boolean {
        const { attemptAt = 0, error, pace, noticesUntil = 0 } = this.state
        return (
            now.getTime() >= noticesUntil &&
            pace !== "popular" &&
            !this.unreachable &&
            !error &&
            !this.waiting(now) &&
            now.getTime() - attemptAt >= CHECKED_LATELY_MS
        )
    }
    /**
     * When a Notice makes the Source due. Undefined when it changes nothing:
     * the Source is unreachable, or waits after a failure.
     */
    dueForNotice(now: Date): Date | undefined {
        const { attemptAt = 0, retryAt = 0, error } = this.state
        if (this.unreachable || error) return undefined
        const from = Math.max(attemptAt + NOTICE_REST_MS, retryAt)
        return new Date(Math.max(now.getTime() - NOTICE_AHEAD_MS, from))
    }
    /**
     * What to ask "only if this changed" with. Once a day the whole answer is
     * read all the same: a site may say "not changed" wrongly, and we may have
     * learned to read more of it.
     */
    validators(now: Date): readonly Validator[] {
        const { lastAnswer } = this.state
        const old =
            lastAnswer?.reading !== ANSWER_READING ||
            now.getTime() - lastAnswer.readAt >= WHOLE_ANSWER_EVERY_MS
        return old ? [] : (lastAnswer?.validators ?? [])
    }
    answered(lastAnswer: LastAnswer) {
        return new RefreshPolicy({ ...this.state, lastAnswer })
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
                    ? now.getTime() + this.#interval(emptyCount, now)
                    : this.state.dueAt,
            ),
        })
    }
    /**
     * The operator lets an unreachable Source be tried again: at `at`, and
     * from then on as if it had not failed before. What readers see of its
     * last failure stays until then.
     */
    triedAgain(at: Date) {
        return new RefreshPolicy({
            ...this.state,
            failures: 0,
            automaticFailures: 0,
            dueAt: at.getTime(),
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
            // PostgreSQL cannot read a NUL back from JSON.
            error: error.replaceAll("\0", ""),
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
 *
 * Neither of the others counts while a whole platform fails (`failureCounts`).
 */
export type FailureFault = "source" | "ours" | "unclear"

/**
 * For older Posts, which few failures stop: another Source must have been
 * reached this recently for a missing answer to count, because one reached
 * earlier may be from before an outage of ours began.
 */
export const REACHED_WITHIN_MS = 60 * 60 * 1000

/**
 * A platform's other Sources tried this recently show whether it works. Every
 * followed Source is tried at least twice in this time.
 */
export const NEIGHBOURS_TRIED_WITHIN_MS = 24 * 60 * 60 * 1000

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

/**
 * Why a refresh failed, for the operator (`/metrics`). A fixed set: it never
 * holds an error's text or a link.
 * - `blocked`: refused us (401, 403 and the other 4xx);
 * - `rate-limited`: we ask too often (429);
 * - `not-found`: the account is gone, or no longer public;
 * - `site-error`: the site failed (5xx);
 * - `unreadable`: it answered with something we cannot read;
 * - `no-answer`: a timeout or a broken connection;
 * - `ours`: our key, configuration or storage.
 */
export const FAILURE_REASONS = [
    "blocked",
    "rate-limited",
    "not-found",
    "site-error",
    "unreadable",
    "no-answer",
    "ours",
] as const
export type FailureReason = (typeof FAILURE_REASONS)[number]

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
    get failureReason(): FailureReason {
        const { status } = this
        if (this.removed) return "not-found"
        if (!status) return "no-answer"
        if (status === 429) return "rate-limited"
        if (status === 404 || status === 410) return "not-found"
        if (status >= 500) return "site-error"
        return status >= 400 ? "blocked" : "unreadable"
    }
}

/** The platform answered that it does not show this account. */
export class AccountHidden extends SourceUnavailable {
    override get failureReason(): FailureReason {
        return "not-found"
    }
}

/** Too many refreshes ran for this one to get its turn: the Source was not asked. */
export class RefreshesBusy extends Error {
    constructor() {
        super("Too many refreshes at once")
    }
}

/**
 * Until when a failure asks us to leave the whole site alone: it says we ask
 * too often, or that it is busy and when to come back. Undefined for a
 * failure of one Source.
 */
export function siteWaitAfter(error: unknown, now: Date): Date | undefined {
    if (!(error instanceof SourceUnavailable)) return undefined
    if (error.status === 429)
        return new Date(error.retryAt ?? now.getTime() + UNSTATED_WAIT_MS)
    if (error.status === 503 && error.retryAt) return new Date(error.retryAt)
    return undefined
}
