import {
    faultOf,
    type FailureFault,
    type LastAnswer,
    siteWaitAfter,
    SourceUnavailable,
    type RefreshMode,
} from "../../domain/sources/refreshPolicy.js"
import { type Post, PREVIEW_POSTS } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import {
    PrivateProfile,
    Source,
    UnreadableProfile,
    UnreadableSpotifyShow,
    UnreadableYouTubeChannel,
} from "../../domain/sources/source.js"
import type { SourceHistoryRepository } from "../../domain/sources/sourceHistoryRepository.js"
import {
    failureReasonOf,
    platformGroupOf,
} from "../../domain/sources/platformHealth.js"
import type { PlatformHealthRepository } from "../../domain/sources/platformHealthRepository.js"
import {
    PlatformOff,
    type PlatformsOff,
} from "../../domain/sources/platformsOff.js"
import { checkPace } from "../../domain/sources/audience.js"
import { siteOf } from "../../domain/sources/site.js"
import type { SiteWaitRepository } from "../../domain/sources/siteWaitRepository.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { postsForSubscribers } from "../../domain/userPosts/postDistribution.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import { feedFingerprint } from "../feeds/feedFingerprint.js"
import { fetchedPost } from "../feeds/fetchedPost.js"
import type { ImageArchiveRequests } from "../images/imageArchive.js"
import {
    imageUses,
    postImageOrigins,
    sourceImageOrigins,
} from "../../domain/images/imageOrigins.js"
import type { Transaction } from "../transaction.js"
import type { NewPostsHook } from "../notifications/newPostNotifications.js"
import { failureCounts } from "./failureCounts.js"
import { publishRefreshState, type RefreshEvents } from "./refreshEvents.js"

export class InvalidRssLink extends Error {
    constructor(readonly fault?: FailureFault) {
        super("This link is not a valid RSS feed")
    }
}

export interface RefreshSourceDeps {
    sources: SourceRepository
    siteWaits: SiteWaitRepository
    /** Their Sources are not refreshed. */
    platformsOff: PlatformsOff
    /** Counts how refreshes end, for the operator. */
    platformHealth: Pick<PlatformHealthRepository, "record">
    sourceHistories: Pick<SourceHistoryRepository, "find">
    posts: PostRepository
    subscriptions: SubscriptionRepository
    userPosts: UserPostRepository
    feeds: FeedFetcher
    transaction: Transaction
    /** Archives images of newly stored Posts and the Source; `noImageArchive` when the archive is off. */
    images: ImageArchiveRequests
    /** Notifies readers of Posts that started unread. */
    newPosts: NewPostsHook
    /** Publishes `source.refreshState` to subscribers. */
    events: RefreshEvents
}

/**
 * Whether a failed refresh counts towards unreachable (`failureCounts`). An
 * unclear failure needs another Source reached since this one's previous
 * attempt, so an outage of ours can add one failure at most, which only tips
 * a Source that already failed all the others.
 */
async function countsAgainst(
    source: Source,
    error: unknown,
    deps: RefreshSourceDeps,
    now: Date,
): Promise<boolean> {
    const fromSource =
        error instanceof SourceUnavailable ||
        error instanceof UnreadableYouTubeChannel ||
        error instanceof UnreadableSpotifyShow ||
        error instanceof UnreadableProfile ||
        error instanceof PrivateProfile ||
        error instanceof InvalidRssLink
    // Anything else broke while storing what the Source sent.
    if (!fromSource) return false
    const { rssLink } = source
    return failureCounts(
        { rssLink, fault: faultOf(error), now },
        deps.sources,
        () =>
            deps.sources.anyReachedSince(
                new Date(source.refresh.state.attemptAt ?? 0),
                rssLink,
            ),
    )
}

/**
 * Counts how a refresh ended. A Source that was never read is left out while
 * it fails: its link may only be a reader's mistake. Never rejects.
 */
async function countRefresh(
    source: Source,
    failure: { error: unknown } | undefined,
    deps: RefreshSourceDeps,
    now: Date,
): Promise<void> {
    if (failure && source.lastFetchAt.getTime() === 0) return
    await deps.platformHealth
        .record(
            platformGroupOf(source.rssLink),
            failure ? failureReasonOf(failure.error) : "worked",
            now,
        )
        .catch(() => {})
}

async function fetchAndStoreSource(
    attemptedSource: Source,
    deps: RefreshSourceDeps,
    now: Date,
) {
    const { rssLink } = attemptedSource
    const { feeds } = deps
    const history = await deps.sourceHistories.find(rssLink)
    let fetched
    try {
        const options = {
            existingSourceImageUrl: attemptedSource.imageUrl,
            wholeHistory: history?.state === "complete",
        }
        const known = attemptedSource.refresh.validators(now)
        fetched =
            known.length > 0 && feeds.fetchIfChanged
                ? await feeds.fetchIfChanged(rssLink, known, options)
                : await feeds.fetch(rssLink, options)
    } catch (error) {
        if (
            error instanceof SourceUnavailable ||
            error instanceof UnreadableYouTubeChannel ||
            error instanceof UnreadableSpotifyShow ||
            error instanceof UnreadableProfile ||
            error instanceof PrivateProfile
        )
            throw error
        throw new InvalidRssLink(faultOf(error))
    }

    const { lastAnswer } = attemptedSource.refresh.state
    if (!fetched)
        return {
            // As stored: the site says they are the same.
            posts: undefined,
            newPosts: [],
            storedSource: attemptedSource.recordFetch({ fetchedAt: now }),
            lastAnswer,
        }

    const posts = fetched.items.map((item) => fetchedPost(rssLink, item))
    const withdrawn = (fetched.withdrawn ?? []).map((item) =>
        fetchedPost(rssLink, item),
    )

    const storedSource = attemptedSource.recordFetch({
        title: fetched.title,
        kind: fetched.kind,
        // Missing Source artwork clears the old value.
        imageUrl: fetched.imageUrl ?? null,
        fetchedAt: fetched.fetchedAt,
    })
    const before = await deps.posts.storedIds(
        rssLink,
        [...posts, ...withdrawn].map((post) => post.id),
    )
    const answer: LastAnswer = {
        fingerprint: feedFingerprint(fetched),
        readAt: now.getTime(),
        ...(fetched.validators?.length
            ? { validators: fetched.validators }
            : {}),
    }
    const same =
        answer.fingerprint === lastAnswer?.fingerprint &&
        posts.every((post) => before.has(post.id))
    // The Source itself is stored with the outcome.
    if (same)
        return {
            posts,
            newPosts: [],
            storedSource,
            lastAnswer: answer,
            retryAt: fetched.retryAt,
        }
    const { newPosts, discovery } = await deps.transaction(async () => {
        await deps.sources.save(storedSource)
        // New to this Source: a Post another Source stored first stays there.
        const newPosts = await deps.posts.saveAll([
            ...posts,
            ...withdrawn.filter((post) => before.has(post.id)),
        ])
        const subscribers = await deps.subscriptions.listByLink(rssLink)
        const created = await deps.userPosts.addMissing(
            postsForSubscribers(subscribers, newPosts),
        )
        // In the same transaction, so a crawl's Posts and their notifications commit together.
        return {
            newPosts,
            discovery: await deps.newPosts.record(created, subscribers),
        }
    })
    const own = new Set([...before, ...newPosts.map((post) => post.id)])

    return {
        posts: posts.filter((post) => own.has(post.id)),
        newPosts,
        storedSource,
        lastAnswer: answer,
        discovery,
        retryAt: fetched.retryAt,
    }
}

type RefreshResult = {
    /**
     * The Posts of the answer it read. When it read none (not due, held, or
     * the site said nothing changed) the newest stored ones, as many as a
     * preview shows.
     */
    posts: Post[]
    source?: Source
    /**
     * The Source was just reached, by this run or one it waited for; false when
     * nothing was fetched (not due, in cooldown) or that other run failed.
     */
    refreshed?: boolean
}

const running = new WeakMap<
    SourceRepository,
    Map<string, Promise<RefreshResult>>
>()
/** Refreshes a Source and returns its Posts. */
export async function refreshSource(
    rssLink: string,
    deps: RefreshSourceDeps,
    mode: RefreshMode = "preview",
    now = new Date(),
): Promise<Post[]> {
    return (await refreshPostsAndSource(rssLink, deps, mode, now)).posts
}

/**
 * Refreshes a Source and returns its Posts plus the Source state the refresh
 * read or stored (refresh time, cooldown), so callers need not read it again.
 * Overlapping refreshes of one Source share a single run. Throws `PlatformOff`
 * while its platform is switched off, which is no failure of the Source.
 */
export async function refreshPostsAndSource(
    rssLink: string,
    deps: RefreshSourceDeps,
    mode: RefreshMode,
    now = new Date(),
): Promise<RefreshResult> {
    if (deps.platformsOff.holds(rssLink)) {
        // The crawl postpones them; this one became due just now.
        if (mode === "automatic") return { posts: [] }
        throw new PlatformOff(platformGroupOf(rssLink))
    }
    const requestedAt = performance.timeOrigin + performance.now()
    let requests = running.get(deps.sources)
    if (!requests) {
        requests = new Map()
        running.set(deps.sources, requests)
    }
    const pending = requests.get(rssLink)
    if (pending) return pending
    const work = async (overlapped = false) => {
        const existing = await deps.sources.findByLink(rssLink)
        // The scheduled crawl only refreshes stored Sources. Under the refresh lock, a
        // missing one was erased with its last subscriber's account (ADR 0002); do not
        // bring it back. (Manual refresh requires a Subscription, so its Source exists.)
        if (!existing && mode === "automatic") return { posts: [] as Post[] }
        let source =
            existing ?? new Source({ rssLink, lastFetchAt: new Date(0) })
        if (mode === "automatic")
            source = new Source({
                ...source,
                refreshState: source.refresh.dailyReset(now, 0).state,
            })
        const joined =
            overlapped ||
            (existing?.refresh.state.completedAt ?? -Infinity) >= requestedAt
        if (
            joined ||
            (existing?.refresh.state.attemptAt ?? -Infinity) >= now.getTime() ||
            !source.refresh.canAttempt(now, mode)
        ) {
            // Listed as due, yet not to be checked: storing it corrects that.
            if (
                existing &&
                mode === "automatic" &&
                !source.refresh.canAttempt(now, mode)
            )
                await deps.sources.save(existing)
            if (
                source.lastFetchAt.getTime() === 0 &&
                source.refresh.state.error
            )
                return {
                    error: new SourceUnavailable(source.refresh.state.error),
                }
            return {
                posts: await deps.posts.listNewest(rssLink, PREVIEW_POSTS),
                source: existing ?? undefined,
                joined: joined && existing?.refresh.state.error === undefined,
            }
        }
        const site = siteOf(rssLink)
        const heldUntil = await deps.siteWaits.heldUntil(site, now)
        // A Source nobody has read yet is asked for once all the same: the
        // reader adding it waits for the answer.
        if (heldUntil && existing && source.lastFetchAt.getTime() > 0) {
            const waiting = new Source({
                ...source,
                refreshState: source.refresh.held(heldUntil).state,
            })
            // The reader who asked sees until when.
            if (mode === "manual") await deps.sources.save(waiting)
            return {
                posts: await deps.posts.listNewest(rssLink, PREVIEW_POSTS),
                source: waiting,
            }
        }
        const audience = await deps.subscriptions.audienceOf(rssLink)
        const attempted = source.refresh
            .paced(checkPace(audience, now))
            .attempt(now, mode)
        const attemptedSource = new Source({
            ...source,
            refreshState: attempted.state,
        })
        await deps.sources.save(attemptedSource)
        await publishRefreshState(
            deps.events,
            rssLink,
            "refreshing",
            attemptedSource,
        )
        try {
            const fetched = await fetchAndStoreSource(
                attemptedSource,
                deps,
                now,
            )
            const { newPosts, storedSource, discovery, retryAt } = fetched
            // The crawl, which has no use for them, does not read them again.
            const posts =
                fetched.posts ??
                (mode === "automatic"
                    ? []
                    : await deps.posts.listNewest(rssLink, PREVIEW_POSTS))
            // It answered, but asked for a wait.
            if (retryAt) await deps.siteWaits.hold(site, new Date(retryAt))
            const policy = (
                fetched.lastAnswer
                    ? attempted.answered(fetched.lastAnswer)
                    : attempted
            )
                .succeeded(now, newPosts.length > 0, mode, retryAt)
                .completed(performance.timeOrigin + performance.now())
            const finalSource = new Source({
                ...storedSource,
                refreshState: policy.state,
            })
            await deps.sources.save(finalSource)
            const imageOrigins = [
                ...sourceImageOrigins(finalSource),
                ...newPosts.flatMap(postImageOrigins),
            ]
            const uses = imageUses({ sources: [finalSource], posts: newPosts })
            return { posts, imageOrigins, uses, discovery, finalSource }
        } catch (error) {
            const siteWait = siteWaitAfter(error, now)
            if (siteWait) await deps.siteWaits.hold(site, siteWait)
            const policy = attempted
                .failed(
                    now,
                    error instanceof Error ? error.message : "Refresh failed",
                    error instanceof SourceUnavailable
                        ? error.retryAt
                        : undefined,
                    error instanceof SourceUnavailable && error.removed,
                    mode,
                    mode === "automatic" &&
                        (await countsAgainst(source, error, deps, now)),
                )
                .completed(performance.timeOrigin + performance.now())
            const finalSource = new Source({
                ...source,
                refreshState: policy.state,
            })
            await deps.sources.save(finalSource)
            return { error, finalSource }
        }
    }
    const request = (async () => {
        const result = deps.sources.serializeRefresh
            ? await deps.sources.serializeRefresh(rssLink, work, mode)
            : await deps.transaction(work)
        if (result.finalSource) {
            await countRefresh(
                result.finalSource,
                "error" in result ? { error: result.error } : undefined,
                deps,
                now,
            )
            // After commit, so a reader that reloads sees the stored outcome.
            await publishRefreshState(
                deps.events,
                rssLink,
                "error" in result ? "failed" : "succeeded",
                result.finalSource,
            )
        }
        if ("error" in result) throw result.error
        // Outside the refresh lock; the request never rejects.
        const imageOrigins = "imageOrigins" in result ? result.imageOrigins : []
        if (imageOrigins && imageOrigins.length > 0)
            await deps.images.request(imageOrigins, {
                uses: "uses" in result ? result.uses : undefined,
            })
        // After commit and outside the lock; announcing never rejects.
        const discovery = "discovery" in result ? result.discovery : undefined
        if (discovery) await deps.newPosts.announce(discovery)
        return {
            posts: result.posts,
            source: result.finalSource ?? result.source,
            refreshed:
                result.finalSource !== undefined ||
                ("joined" in result && result.joined === true),
        }
    })()
    requests.set(rssLink, request)
    try {
        return await request
    } finally {
        requests.delete(rssLink)
    }
}
