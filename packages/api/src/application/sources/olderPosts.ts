import { withReadingLengths } from "../../domain/posts/postLength.js"
import { tellLengths, withLengths, type VideoLengths } from "./videoLengths.js"
import type { EventBus } from "../../domain/events/eventBus.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import { imageUses } from "../../domain/images/imageOrigins.js"
import type { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import {
    OLDER_POSTS_RETRY_AFTER_MS,
    SourceHistory,
} from "../../domain/sources/sourceHistory.js"
import {
    type FailureFault,
    ownWork,
    siteWaitAfter,
    REACHED_WITHIN_MS,
} from "../../domain/sources/refreshPolicy.js"
import { siteOf } from "../../domain/sources/site.js"
import {
    OFF_PAGE_WAIT_MS,
    type PlatformsOff,
} from "../../domain/sources/platformsOff.js"
import type { SiteWaitRepository } from "../../domain/sources/siteWaitRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { fetchedPost } from "../feeds/fetchedPost.js"
import { failureCounts } from "./failureCounts.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
    type OlderPostsReaders,
} from "../feeds/olderPostsReader.js"
import type { ImageArchiveRequests } from "../images/imageArchive.js"
import type { Transaction } from "../transaction.js"

/**
 * One page of one load: `load` is the load's start (ms), so a page of an
 * earlier load of the same Source (before its Source was erased and
 * subscribed again) is never mistaken for this one; `page` numbers the page
 * (pages stored before it). `retryOf` marks the daily retry of a failed load:
 * the failure it answers (ms), so each retry is a job of its own.
 * `readerWaiting` marks the retry a reader asked for: the Source shows as
 * refreshing until it ends, so it gives up soon.
 */
export type OlderPostsPageJob = {
    rssLink: string
    load: number
    page: number
    retryOf?: number
    readerWaiting?: true
}

/** The job for a load's next page; for a failed or restarted load, its retry. */
export function nextPageJob(history: SourceHistory): OlderPostsPageJob {
    const retryOf = history.failedAt
    return {
        rssLink: history.rssLink,
        load: history.load,
        page: history.pages,
        ...(retryOf !== undefined ? { retryOf } : {}),
        ...(retryOf !== undefined && history.isLoading
            ? { readerWaiting: true as const }
            : {}),
    }
}

/** Adds the job that reads one page of a Source's older Posts. */
export interface OlderPostsQueue {
    /** Adding the same page twice, from a retry or the reconciler, keeps one job. */
    enqueuePage(job: OlderPostsPageJob): Promise<void>
    /**
     * The page's job failed for good without the load recording it (it
     * stalled too often, or recording the failure failed): its id stays
     * taken, so queuing it again would do nothing.
     */
    pageFailed(job: OlderPostsPageJob): Promise<boolean>
    /**
     * A reader is waiting for this page: it runs before the other waiting
     * pages, still within the queue's rate limit. A page that is running,
     * retrying after a failure or done is left alone; a lost one is queued.
     */
    hurryPage(job: OlderPostsPageJob): Promise<void>
}

export interface OlderPostsLog {
    info(details: object, message: string): void
    warn(details: object, message: string): void
}

/** Older Posts read per query when queuing their images. */
const OLDER_IMAGE_PAGE = 500

export interface OlderPostsDeps {
    histories: SourceHistoryRepository
    /** Tells an outage of ours from a Source that does not answer. */
    sources: Pick<
        SourceRepository,
        "anyReachedSince" | "neighboursReadable" | "findByLink"
    >
    /** Says how long YouTube videos take. */
    videoLengths: VideoLengths
    siteWaits: SiteWaitRepository
    /** Their Sources load nothing: the pages wait. */
    platformsOff: PlatformsOff
    posts: Pick<PostRepository, "addOlder" | "olderImagePosts">
    readers: OlderPostsReaders
    queue: OlderPostsQueue
    transaction: Transaction
    /** Archives the loaded Posts' images at low priority once loading ends; `noImageArchive` when the archive is off. */
    images: ImageArchiveRequests
    /** Publishes `source.olderPosts`. */
    events: Pick<EventBus<EventPayloads>, "publish">
    log: OlderPostsLog
    now: () => Date
}

/** Starts a Source's older-Posts load from the subscribe transaction. */
export interface OlderPostsHook {
    /**
     * Call inside the subscribe transaction, before the Subscription is
     * stored. Stores a new load when this is the Source's first Subscription
     * and its platform can read older Posts; returns it to announce.
     */
    record(rssLink: string): Promise<SourceHistory | undefined>
    /** After commit: queues the first page and tells subscribers. Never rejects. */
    announce(history: SourceHistory): Promise<void>
    /**
     * A reader reached the end of a list of these Sources: the next page of
     * each one still loading older Posts goes ahead of other waiting pages.
     * Returns those Sources. A page it could not move still loads at the
     * background pace, so a queue error is logged, never thrown.
     */
    hurry(rssLinks: readonly string[]): Promise<string[]>
    /**
     * A reader refreshed this Source and it answered: a load of its older
     * Posts that stopped as unreachable tries again now. Never rejects.
     */
    retry(rssLink: string): Promise<void>
}

export function olderPostsHook(
    deps: Pick<
        OlderPostsDeps,
        | "histories"
        | "readers"
        | "platformsOff"
        | "queue"
        | "transaction"
        | "events"
        | "log"
        | "now"
    > & { subscriptions: Pick<SubscriptionRepository, "subscribedBefore"> },
): OlderPostsHook {
    return {
        async record(rssLink) {
            if (!deps.readers.readerFor(rssLink)) return undefined
            const history = SourceHistory.startOnSubscribe({
                rssLink,
                subscribedBefore:
                    await deps.subscriptions.subscribedBefore(rssLink),
                now: deps.now(),
            })
            if (!history) return undefined
            return (await deps.histories.start(history)) ? history : undefined
        },
        async announce(history) {
            await publishOlderPosts(deps, history)
            try {
                await deps.queue.enqueuePage(nextPageJob(history))
            } catch (error) {
                // The reconciler queues it once Redis is back.
                deps.log.warn(
                    { err: error, rssLink: history.rssLink },
                    "could not queue the first page of older Posts",
                )
            }
        },
        async hurry(rssLinks) {
            const loading = await deps.histories.listLoadingOf(
                rssLinks.filter((link) => !deps.platformsOff.holds(link)),
            )
            for (const history of loading) {
                try {
                    await deps.queue.hurryPage(nextPageJob(history))
                } catch (error) {
                    deps.log.warn(
                        { err: error, rssLink: history.rssLink },
                        "could not move a page of older Posts ahead",
                    )
                }
            }
            return loading.map((history) => history.rssLink)
        },
        async retry(rssLink) {
            try {
                const history = await deps.transaction(async () => {
                    const current = await deps.histories.lockForPage(rssLink)
                    const next = current?.retryForReader(deps.now())
                    if (next) await deps.histories.save(next)
                    return next
                })
                if (!history) return
                await publishOlderPosts(deps, history)
                await deps.queue.enqueuePage(nextPageJob(history))
            } catch (error) {
                // Stored but not queued: the reconciler queues it.
                deps.log.warn(
                    { err: error, rssLink },
                    "could not retry a stopped load of older Posts",
                )
            }
        },
    }
}

export type OlderPostsPageResult =
    | { status: "stored"; history: SourceHistory; stored: number }
    /** Another run stored this page, or the load had already finished. */
    | { status: "skipped" }
    /** Its site asked us to wait, or its platform is off: nothing was read. */
    | { status: "held"; until: Date }

/**
 * Reads and stores one page of a Source's older Posts: the job behind
 * `history.page`. The page and the load's progress (cursor, count, state)
 * commit in one transaction, so a crash or deploy resumes from the stored
 * cursor; a second run of the same page stores nothing. Loaded Posts get no
 * per-user rows (read for everyone) and no Notifications, and a Post polling
 * already stored is left as it is. Throws when the provider fails, so the job
 * retries with backoff; `failOlderPosts` records the last failure. An error
 * of our own storage or queue is an `OwnFailure`, so it never counts against
 * the Source.
 */
export async function loadOlderPostsPage(
    input: OlderPostsPageJob,
    deps: OlderPostsDeps,
    options: { signal?: AbortSignal } = {},
): Promise<OlderPostsPageResult> {
    const { rssLink } = input
    const history = await ownWork(() => deps.histories.find(rssLink))
    if (!history?.ownsPage(input) || history.pages < input.page)
        return { status: "skipped" }
    if (history.pages > input.page) {
        // The page was stored but its successor was not queued (Redis was down).
        await ownWork(() => deps.queue.enqueuePage(nextPageJob(history)))
        return { status: "skipped" }
    }
    const reader = deps.readers.readerFor(rssLink)
    if (!reader) {
        // The platform's reader was turned off (its key removed) mid-load.
        await failOlderPosts(input, "No reader for this Source", deps, {
            fault: "ours",
        })
        return { status: "skipped" }
    }
    const site = siteOf(rssLink)
    const until = deps.platformsOff.holds(rssLink)
        ? new Date(deps.now().getTime() + OFF_PAGE_WAIT_MS)
        : await ownWork(() => deps.siteWaits.heldUntil(site, deps.now()))
    if (until && input.readerWaiting) {
        // The Source shows as refreshing until this ends, so it ends now.
        await failOlderPosts(
            input,
            "The site asked for a wait, or its platform is off",
            deps,
            {
                fault: "ours",
            },
        )
        return { status: "skipped" }
    }
    if (until) return { status: "held", until }
    let page: OlderPostsPage
    try {
        page = await reader.readPage(rssLink, history.cursor, options)
    } catch (error) {
        const siteWait = siteWaitAfter(error, deps.now())
        if (siteWait) await ownWork(() => deps.siteWaits.hold(site, siteWait))
        if (!(error instanceof InvalidOlderPostsCursor)) throw error
        // A stored cursor a retry cannot read never will be: the next retry
        // starts again from the newest page. A cursor this load just read is
        // left for the next day's retry to try once more.
        await failOlderPosts(input, error.message, deps, {
            fromStart: input.retryOf !== undefined,
        })
        return { status: "skipped" }
    }
    const read = page.items.map((item) => fetchedPost(rssLink, item))
    const lengths = await tellLengths(read, deps.videoLengths)
    const source = await deps.sources.findByLink(rssLink)
    const posts = withReadingLengths(withLengths(read, lengths), source?.kind)
    return ownWork(() => storePage(input, history, posts, page.next, deps))
}

/** Stores a page with the load's progress, then queues the next one. */
async function storePage(
    input: OlderPostsPageJob,
    history: SourceHistory,
    posts: Post[],
    next: string | undefined,
    deps: OlderPostsDeps,
): Promise<OlderPostsPageResult> {
    const { rssLink } = input
    const result = await deps.transaction(async () => {
        const current = await deps.histories.lockForPage(rssLink)
        if (!current?.ownsPage(input) || current.pages !== history.pages)
            return undefined
        const taken = current.takePage(posts, next, deps.now())
        const stored = await deps.posts.addOlder(taken.posts)
        await deps.histories.save(taken.history)
        return {
            history: taken.history,
            stored: stored.length,
            repeated: taken.repeated,
        }
    })
    if (!result) return { status: "skipped" }
    const { history: taken, stored, repeated } = result
    if (repeated)
        deps.log.warn(
            { rssLink, pages: taken.pages, loaded: taken.loaded },
            "the provider repeated a page of older Posts; the load ends here",
        )
    if (taken.isLoading) {
        // Lists at their end continue with the stored page.
        await publishOlderPosts(deps, taken)
        await deps.queue.enqueuePage(nextPageJob(taken))
    } else await finished(taken, deps)
    return { status: "stored", history: taken, stored }
}

/**
 * The page's job used its last attempt: the load stops as failed and keeps
 * the Posts it stored, and tries again a day later. A load that moved on
 * meanwhile is left alone.
 */
export async function failOlderPosts(
    input: OlderPostsPageJob,
    error: string,
    deps: OlderPostsDeps,
    options: { fromStart?: boolean; fault?: FailureFault } = {},
): Promise<void> {
    const fault = options.fault ?? "source"

    const result = await deps.transaction(async () => {
        const current = await deps.histories.lockForPage(input.rssLink)
        if (!current?.ownsPage(input) || current.pages !== input.page)
            return undefined
        const next = options.fromStart
            ? current.failFromStart(error, deps.now())
            : current.fail(
                  error,
                  deps.now(),
                  await failureCounts(
                      { rssLink: input.rssLink, fault, now: deps.now() },
                      deps.sources,
                      () =>
                          deps.sources.anyReachedSince(
                              new Date(
                                  deps.now().getTime() - REACHED_WITHIN_MS,
                              ),
                          ),
                  ),
              )
        await deps.histories.save(next)
        return {
            next,
            retried: current.failedAt !== undefined,
            changed: next.state !== current.state,
        }
    })
    if (!result) return
    if (result.retried) {
        // A retry that stored nothing: no Post arrived, so nothing is archived
        // again, and readers hear of it only when what they see changes.
        const stopped = result.next.state === "unreachable"
        if (result.changed) await publishOlderPosts(deps, result.next)
        deps.log.info(
            {
                rssLink: result.next.rssLink,
                loaded: result.next.loaded,
                error,
            },
            stopped
                ? "the retries of older Posts failed; only a reader's refresh tries again"
                : "the retry of older Posts failed; it tries again tomorrow",
        )
        return
    }
    await finished(result.next, deps)
}

/**
 * Queues the current page of every load in progress, and the retry of every
 * load that failed a day ago or more, from its stored cursor, or from the
 * newest page after `SourceHistory.failFromStart` (duplicate jobs
 * collapse). Ends as failed a load whose page job failed for good without
 * recording it, so its retry waits another day. Returns how many pages it
 * queued. One load's error never holds up the others; when every load failed
 * (Redis or the database is down, or the only load is stuck) it throws, so
 * the reconcile job shows it. Loads of a platform that is off are passed over.
 */
export async function reconcileOlderPosts(
    deps: OlderPostsDeps,
    limit = 500,
): Promise<number> {
    const now = deps.now()
    const due = await deps.histories.listFailedBefore(
        new Date(now.getTime() - OLDER_POSTS_RETRY_AFTER_MS),
        limit,
        deps.platformsOff.names,
    )
    const loading = [
        ...(await deps.histories.listLoading(limit, deps.platformsOff.names)),
        ...due.filter((history) => history.retryDue(now)),
    ]
    let queued = 0
    let lastError: unknown
    let failures = 0
    for (const history of loading) {
        const job = nextPageJob(history)
        try {
            if (await deps.queue.pageFailed(job)) {
                await failOlderPosts(job, "The page job failed", deps, {
                    fault: "ours",
                })
                continue
            }
            await deps.queue.enqueuePage(job)
            queued++
        } catch (error) {
            failures++
            lastError = error
            deps.log.warn(
                { err: error, rssLink: history.rssLink },
                "could not reconcile a load of older Posts",
            )
        }
    }
    if (failures > 0 && failures === loading.length) throw lastError
    return queued
}

/** After the last page: tell subscribers, then archive images at low priority. */
async function finished(history: SourceHistory, deps: OlderPostsDeps) {
    deps.log.info(
        {
            rssLink: history.rssLink,
            state: history.state,
            loaded: history.loaded,
            ...(history.error !== undefined ? { error: history.error } : {}),
        },
        "older Posts finished loading",
    )
    await publishOlderPosts(deps, history)
    try {
        // Thumbnails only; the daily image backfill covers images in content.
        // A thumbnail that also shows in its Post's text is archived for both
        // uses, so the article column gets its large copy (#80).
        let afterId: string | undefined
        for (;;) {
            const page = await deps.posts.olderImagePosts(history.rssLink, {
                afterId,
                limit: OLDER_IMAGE_PAGE,
            })
            const urls = [...new Set(page.map((post) => post.imageUrl))]
            if (urls.length > 0)
                await deps.images.request(urls, {
                    priority: "low",
                    uses: imageUses({ posts: page }),
                })
            if (page.length < OLDER_IMAGE_PAGE) break
            afterId = page.at(-1)!.id
        }
    } catch (error) {
        // The daily image backfill archives what this missed.
        deps.log.warn(
            { err: error, rssLink: history.rssLink },
            "could not queue images of older Posts",
        )
    }
}

async function publishOlderPosts(
    deps: Pick<OlderPostsDeps, "events">,
    history: SourceHistory,
) {
    try {
        await deps.events.publish("source.olderPosts", {
            rssLink: history.rssLink,
            state: history.state,
            loaded: history.loaded,
        })
    } catch {
        // Best effort; clients also read the state from `GET /feed`.
    }
}
