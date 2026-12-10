import { firstCopies, newestPosts } from "../posts/newestPosts.js"
import type { Post } from "../posts/post.js"

/** How many Posts a crawl stores and older Posts a Source loads at most, unless configured otherwise. */
export const DEFAULT_OLDER_POSTS_CAP = 1_000

/**
 * A failed load tries again this long after it failed ("Will try again
 * tomorrow"), from where it stopped (from the newest page after
 * `failFromStart`).
 */
export const OLDER_POSTS_RETRY_AFTER_MS = 24 * 60 * 60 * 1000

export class InvalidSourceHistory extends Error {
    constructor(message: string) {
        super(message)
    }
}

/**
 * - `loading`: pages are still being read.
 * - `complete`: the Source has no older Posts left.
 * - `capped`: the cap was reached before the oldest Post.
 * - `failed`: the provider kept failing; what was loaded stays, and a day
 *   later the load tries again from its cursor, or from the newest page
 *   when that cursor can never be read (`retryDue`, `failFromStart`). It stays
 *   failed until a page of that retry stores.
 */
export type SourceHistoryState = "loading" | "complete" | "capped" | "failed"

/**
 * The one-time load of a Source's older Posts, page by page, after its first
 * Subscription. Loaded Posts are ordinary Posts: read for everyone (no
 * per-user rows) and never notified. The cap (`OLDER_POSTS_CAP`) also limits
 * every crawl, which stores at most that many of a feed's newest Posts
 * (`newestPosts`), so the load's first page keeps the same Posts as the crawl
 * of the same feed. Polling keeps adding new Posts and nothing is deleted.
 */
export class SourceHistory {
    readonly rssLink: string
    readonly state: SourceHistoryState
    /** The reader's position after the last stored page; undefined before the first. */
    readonly cursor?: string
    /** Pages stored so far; also numbers the next page's job. */
    readonly pages: number
    /** Posts the load kept so far, counted against the cap. */
    readonly loaded: number
    /**
     * When the load began. Posts published later belong to polling, which
     * makes them unread and notifies; the load leaves them out.
     */
    readonly startedAt: Date
    readonly updatedAt: Date
    /** The last failure, for operators; never shown to readers. */
    readonly error?: string

    constructor(input: {
        rssLink: string
        state: SourceHistoryState
        cursor?: string
        pages: number
        loaded: number
        startedAt: Date
        updatedAt: Date
        error?: string
    }) {
        if (input.rssLink.trim().length === 0)
            throw new InvalidSourceHistory("Rss link is required")
        if (!Number.isInteger(input.pages) || input.pages < 0)
            throw new InvalidSourceHistory("Pages must be a count")
        if (!Number.isInteger(input.loaded) || input.loaded < 0)
            throw new InvalidSourceHistory("Loaded must be a count")
        this.rssLink = input.rssLink.trim()
        this.state = input.state
        if (input.cursor !== undefined) this.cursor = input.cursor
        this.pages = input.pages
        this.loaded = input.loaded
        this.startedAt = input.startedAt
        this.updatedAt = input.updatedAt
        if (input.error !== undefined) this.error = input.error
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
     * When the load last failed, in ms; undefined unless it is failed. Names
     * the retry that answers this failure (`retryOf` of its page job).
     */
    get failedAt(): number | undefined {
        return this.state === "failed" ? this.updatedAt.getTime() : undefined
    }

    /** A failed load tries again a day after it failed. */
    retryDue(now: Date): boolean {
        const failedAt = this.failedAt
        return (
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
        if (!this.owns(job.load)) return false
        if (this.state === "loading") return job.retryOf === undefined
        return job.retryOf !== undefined && job.retryOf === this.failedAt
    }

    /** Reads pages: it is loading, or failed and may be retried. */
    private get resumable(): boolean {
        return this.state === "loading" || this.state === "failed"
    }

    /**
     * Applies one page read from the cursor: keeps its Posts published before
     * the load started (undated ones too), cut at the cap by the rule a crawl
     * keeps Posts by (`newestPosts`: the newest first), and returns them
     * with the progress to store with them. `next` is the reader's cursor for
     * the following page; undefined when this was the last. On a failed load
     * this is its retry working: the load goes on and the failure is cleared.
     */
    takePage(
        posts: readonly Post[],
        next: string | undefined,
        cap: number,
        now: Date,
    ): { history: SourceHistory; posts: Post[] } {
        if (!this.resumable)
            throw new InvalidSourceHistory("This load has finished")
        if (!Number.isInteger(cap) || cap <= 0)
            throw new InvalidSourceHistory("The cap must be a positive count")
        const older = posts.filter(
            (post) =>
                post.publishedAt === undefined ||
                post.publishedAt.getTime() <= this.startedAt.getTime(),
        )
        const room = Math.max(0, cap - this.loaded)
        const listed = firstCopies(older)
        const kept = newestPosts(listed, room)
        const loaded = this.loaded + kept.length
        const cut = listed.length > room
        let state: SourceHistoryState = "loading"
        if (loaded >= cap && (cut || next !== undefined)) state = "capped"
        else if (next === undefined) state = "complete"
        return {
            posts: kept,
            history: new SourceHistory({
                rssLink: this.rssLink,
                state,
                ...(state === "loading" ? { cursor: next } : {}),
                pages: this.pages + 1,
                loaded,
                startedAt: this.startedAt,
                updatedAt: now,
            }),
        }
    }

    /**
     * The provider kept failing: the load stops and keeps what it stored. A
     * retry that fails again waits another day.
     */
    fail(error: string, now: Date): SourceHistory {
        if (!this.resumable)
            throw new InvalidSourceHistory("This load has finished")
        return new SourceHistory({
            ...this,
            state: "failed",
            updatedAt: now,
            error,
        })
    }

    /**
     * The reader cannot read the stored cursor (its format changed, or the
     * provider expired it), so resuming from it can never work: the load
     * fails and its daily retry starts again from the newest page. It
     * counts its Posts again as it meets them (Posts already stored are
     * not stored twice), so the cap still counts each Post once.
     */
    failFromStart(error: string, now: Date): SourceHistory {
        const failed = this.fail(error, now)
        return new SourceHistory({
            rssLink: failed.rssLink,
            state: failed.state,
            pages: failed.pages,
            loaded: 0,
            startedAt: failed.startedAt,
            updatedAt: failed.updatedAt,
            error,
        })
    }
}
