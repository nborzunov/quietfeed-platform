import type { Post } from "../posts/post.js"
import { checkPage, type PageCheckpoint } from "./pageCheckpoint.js"

/**
 * A failed load tries again this long after it failed ("Will try again
 * tomorrow"), from where it stopped (from the newest page after
 * `failFromStart`).
 */
export const OLDER_POSTS_RETRY_AFTER_MS = 24 * 60 * 60 * 1000

/**
 * How often in a row a load may fail, its first failure and three daily
 * retries, before it stops as `unreachable` (owner decision, #99).
 */
export const OLDER_POSTS_MAX_FAILURES = 4

export class InvalidSourceHistory extends Error {
    constructor(message: string) {
        super(message)
    }
}

/**
 * - `loading`: pages are still being read.
 * - `complete`: the provider has no older page left: the Source's whole
 *   history is loaded. There is no count limit (#77). Also a load whose
 *   provider began to repeat its pages (#82): it has nothing more to give.
 * - `failed`: the provider kept failing; what was loaded stays, and a day
 *   later the load tries again from its cursor, or from the newest page
 *   when that cursor can never be read (`retryDue`, `failFromStart`). It stays
 *   failed until a page of that retry stores.
 * - `unreachable`: the daily retries failed too, so the app stopped trying;
 *   what was loaded stays, and only a reader's refresh tries again
 *   (`retryForReader`).
 */
export const SOURCE_HISTORY_STATES = [
    "loading",
    "complete",
    "failed",
    "unreachable",
] as const
export type SourceHistoryState = (typeof SOURCE_HISTORY_STATES)[number]

/**
 * The one-time load of a Source's older Posts, page by page, after its first
 * Subscription. Loaded Posts are ordinary Posts: read for everyone (no
 * per-user rows) and never notified. It reads until the provider has no
 * older page or repeats one, with no count limit; polling keeps adding new
 * Posts.
 */
export class SourceHistory {
    readonly rssLink: string
    readonly state: SourceHistoryState
    /** The reader's position after the last stored page; undefined before the first. */
    readonly cursor?: string
    /** Pages stored so far; also numbers the next page's job. */
    readonly pages: number
    /** Posts the load kept so far, for progress and logs. */
    readonly loaded: number
    /** Failures in a row, since the last stored page. */
    readonly failures: number
    /**
     * When the load began. Posts published later belong to polling, which
     * makes them unread and notifies; the load leaves them out.
     */
    readonly startedAt: Date
    readonly updatedAt: Date
    /** The last failure, for operators; never shown to readers. */
    readonly error?: string
    /**
     * The page the next ones are compared with (`checkPage`); undefined
     * before the first page with Posts, and once the load failed or ended.
     */
    readonly checkpoint?: PageCheckpoint

    constructor(input: {
        rssLink: string
        state: SourceHistoryState
        cursor?: string
        pages: number
        loaded: number
        failures?: number
        startedAt: Date
        updatedAt: Date
        error?: string
        checkpoint?: PageCheckpoint
    }) {
        if (input.rssLink.trim().length === 0)
            throw new InvalidSourceHistory("Rss link is required")
        if (!Number.isInteger(input.pages) || input.pages < 0)
            throw new InvalidSourceHistory("Pages must be a count")
        if (!Number.isInteger(input.loaded) || input.loaded < 0)
            throw new InvalidSourceHistory("Loaded must be a count")
        const failures = input.failures ?? 0
        if (!Number.isInteger(failures) || failures < 0)
            throw new InvalidSourceHistory("Failures must be a count")
        const { checkpoint } = input
        if (
            checkpoint &&
            (!Number.isInteger(checkpoint.pages) || checkpoint.pages < 1)
        )
            throw new InvalidSourceHistory("A checkpoint has read pages")
        this.rssLink = input.rssLink.trim()
        this.state = input.state
        if (input.cursor !== undefined) this.cursor = input.cursor
        this.pages = input.pages
        this.loaded = input.loaded
        this.failures = failures
        this.startedAt = input.startedAt
        this.updatedAt = input.updatedAt
        if (input.error !== undefined) this.error = input.error
        if (checkpoint) this.checkpoint = checkpoint
    }

    static start(rssLink: string, now: Date): SourceHistory {
        return new SourceHistory({
            rssLink,
            state: "loading",
            pages: 0,
            loaded: 0,
            startedAt: now,
            updatedAt: now,
        })
    }

    /**
     * A Source loads its older Posts once, when it gets its first Subscription
     * ever. A later subscriber, or a resubscription, starts nothing.
     */
    static startOnSubscribe(input: {
        rssLink: string
        /** The Source had a Subscription before, active or ended. */
        subscribedBefore: boolean
        now: Date
    }): SourceHistory | undefined {
        if (input.subscribedBefore) return undefined
        return SourceHistory.start(input.rssLink, input.now)
    }

    get isLoading(): boolean {
        return this.state === "loading"
    }

    /**
     * Tells this load from earlier loads of the same Source (one that was
     * erased and subscribed again): the moment it started, in ms.
     */
    get load(): number {
        return this.startedAt.getTime()
    }

    /** A page job of `load` is one of this load's pages. */
    owns(load: number): boolean {
        return this.load === load
    }

    /**
     * When the load last failed, or a reader restarted it after it stopped
     * (loading, with its failures not yet cleared by a page), in ms;
     * undefined otherwise. Names the retry that answers it (`retryOf` of its
     * page job), so that retry is a job of its own.
     */
    get failedAt(): number | undefined {
        const retrying = this.state === "loading" && this.failures > 0
        return this.state === "failed" || retrying
            ? this.updatedAt.getTime()
            : undefined
    }

    /** A failed load tries again a day after it failed. */
    retryDue(now: Date): boolean {
        const failedAt = this.failedAt
        return (
            this.state === "failed" &&
            failedAt !== undefined &&
            now.getTime() - failedAt >= OLDER_POSTS_RETRY_AFTER_MS
        )
    }

    /**
     * The page job may read the load's next page: one of this load's pages
     * while it loads, or once it failed, the retry of its latest failure
     * (`retryOf`). A job of a finished load, a page job that failed, or the
     * retry of an earlier failure does nothing.
     */
    ownsPage(job: { load: number; retryOf?: number }): boolean {
        return (
            this.owns(job.load) &&
            this.resumable &&
            job.retryOf === this.failedAt
        )
    }

    /** Reads pages: it is loading, or failed and may be retried. */
    private get resumable(): boolean {
        return this.state === "loading" || this.state === "failed"
    }

    /**
     * Applies one page read from the cursor: keeps all its Posts published
     * before the load started (undated ones too), and returns them with the
     * progress to store with them. `next` is the reader's cursor for the
     * following page; undefined when this was the last, which completes the
     * load. There is no count limit. On a failed load this is its retry
     * working: the load goes on and the failure is cleared.
     *
     * `repeated`: the provider would go on, but this page lists the same
     * Posts as an earlier one, so it goes round in a loop. That completes the
     * load too, and the page adds nothing (owner decision, #82). The page is
     * compared as the provider gave it, so pages that store nothing new,
     * because polling or an earlier read stored them, are no loop.
     */
    takePage(
        posts: readonly Post[],
        next: string | undefined,
        now: Date,
    ): { history: SourceHistory; posts: Post[]; repeated: boolean } {
        if (!this.resumable)
            throw new InvalidSourceHistory("This load has finished")
        const check = checkPage(this.checkpoint, posts)
        const repeated = next !== undefined && check.repeated
        const kept = repeated
            ? []
            : posts.filter(
                  (post) =>
                      post.publishedAt === undefined ||
                      post.publishedAt.getTime() <= this.startedAt.getTime(),
              )
        const state: SourceHistoryState =
            next === undefined || repeated ? "complete" : "loading"
        return {
            posts: kept,
            repeated,
            history: new SourceHistory({
                rssLink: this.rssLink,
                state,
                ...(state === "loading"
                    ? { cursor: next, checkpoint: check.checkpoint }
                    : {}),
                pages: this.pages + 1,
                loaded: this.loaded + kept.length,
                startedAt: this.startedAt,
                updatedAt: now,
            }),
        }
    }

    /**
     * The provider kept failing: the load stops and keeps what it stored. A
     * retry that fails again waits another day, until the last one leaves the
     * load unreachable. A failure that is not the Source's (`counts` false,
     * see `FailureFault`) is retried daily without bringing that closer.
     * The checkpoint goes: Posts published before the retry can move the
     * last stored page to the retry's position, which is no loop.
     */
    fail(error: string, now: Date, counts = true): SourceHistory {
        if (!this.resumable)
            throw new InvalidSourceHistory("This load has finished")
        const failures = this.failures + (counts ? 1 : 0)
        return new SourceHistory({
            ...this,
            state:
                failures >= OLDER_POSTS_MAX_FAILURES ? "unreachable" : "failed",
            failures,
            updatedAt: now,
            error,
            checkpoint: undefined,
        })
    }

    /**
     * A reader refreshed the Source: a load that stopped as unreachable gets
     * one more try, now, from where it stopped, and shows as loading while it
     * runs (never as failed, which promises a daily retry). Undefined for any other
     * load, which goes on by itself.
     */
    retryForReader(now: Date): SourceHistory | undefined {
        if (this.state !== "unreachable") return undefined
        return new SourceHistory({
            ...this,
            state: "loading",
            failures: OLDER_POSTS_MAX_FAILURES - 1,
            updatedAt: now,
        })
    }

    /**
     * The operator lets a load that stopped as unreachable go on: its next
     * daily retry is due at `at`, from where it stopped, with every failure
     * forgiven. Undefined for any other load.
     */
    triedAgain(at: Date): SourceHistory | undefined {
        if (this.state !== "unreachable") return undefined
        return new SourceHistory({
            ...this,
            state: "failed",
            failures: 0,
            updatedAt: new Date(at.getTime() - OLDER_POSTS_RETRY_AFTER_MS),
        })
    }

    /**
     * The reader cannot read the stored cursor (its format changed, or the
     * provider expired it), so resuming from it can never work: the load
     * fails and its daily retry starts again from the newest page. It
     * counts its Posts again as it meets them (Posts already stored are
     * not stored twice), so `loaded` still counts each Post once. That
     * restart is always tried: this failure never makes the load unreachable.
     */
    failFromStart(error: string, now: Date): SourceHistory {
        const failed = this.fail(error, now)
        return new SourceHistory({
            rssLink: failed.rssLink,
            state: "failed",
            pages: failed.pages,
            loaded: 0,
            failures: Math.min(failed.failures, OLDER_POSTS_MAX_FAILURES - 1),
            startedAt: failed.startedAt,
            updatedAt: failed.updatedAt,
            error,
        })
    }
}
