import {
    faultOf,
    type FailureFault,
    SourceUnavailable,
    type RefreshMode,
} from "../../domain/sources/refreshPolicy.js"
import type { Post } from "../../domain/posts/post.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import {
    PrivateProfile,
    Source,
    UnreadableProfile,
    UnreadableSpotifyShow,
    UnreadableYouTubeChannel,
} from "../../domain/sources/source.js"
import type { SourceRepository } from "../../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import { postsForSubscribers } from "../../domain/userPosts/postDistribution.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { FeedFetcher } from "../feeds/feedFetcher.js"
import { fetchedPost } from "../feeds/fetchedPost.js"
import type { ImageArchiveRequests } from "../images/imageArchive.js"
import {
    imageUses,
    postImageOrigins,
    sourceImageOrigins,
} from "../../domain/images/imageOrigins.js"
import type { Transaction } from "../transaction.js"
import type { NewPostsHook } from "../notifications/newPostNotifications.js"
import { publishRefreshState, type RefreshEvents } from "./refreshEvents.js"

export class InvalidRssLink extends Error {
    constructor(readonly fault?: FailureFault) {
        super("This link is not a valid RSS feed")
    }
}

export interface RefreshSourceDeps {
    sources: SourceRepository
    posts: PostRepository
    subscriptions: SubscriptionRepository
    userPosts: UserPostRepository
    feeds: FeedFetcher
    transaction: Transaction
    /** Archives images of newly stored Posts and the Source; absent means no archive. */
    images?: ImageArchiveRequests
    /** Notifies readers of Posts that started unread; absent means no notifications. */
    newPosts?: NewPostsHook
    /** Publishes `source.refreshState` to subscribers; absent means no live status. */
    events?: RefreshEvents
}

/**
 * Whether a failed refresh counts towards unreachable: it is the Source's
 * own failure, or nobody's for certain while another Source was reached
 * since this one's previous attempt. An outage of ours can so add one failure
 * at most, which only tips a Source that already failed all the others.
 */
async function countsAgainst(
    source: Source,
    error: unknown,
    deps: RefreshSourceDeps,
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
    const fault = faultOf(error)
    if (fault !== "unclear") return fault === "source"
    return deps.sources.anyReachedSince(
        new Date(source.refresh.state.attemptAt ?? 0),
        source.rssLink,
    )
}

async function fetchAndStoreSource(
    attemptedSource: Source,
    deps: RefreshSourceDeps,
) {
    const { rssLink } = attemptedSource
    // Nobody misses what came while nobody followed: that is a first poll.
    const followed = (await deps.subscriptions.listByLink(rssLink)).length > 0
    const polledBefore = attemptedSource.lastFetchAt.getTime() > 0
    let fetched
    try {
        fetched = await deps.feeds.fetch(rssLink, {
            existingSourceImageUrl: attemptedSource.imageUrl,
            ...(followed && polledBefore
                ? {
                      since: attemptedSource.lastFetchAt,
                      unfinished: attemptedSource.refresh.state.unfinished,
                  }
                : {}),
        })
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
    const { newPosts, discovery } = await deps.transaction(async () => {
        await deps.sources.save(storedSource)
        // New to this Source: a Post another Source stored first stays there.
        const newPosts = await deps.posts.saveAll([
            ...posts,
            ...withdrawn.filter((post) => before.has(post.id)),
        ])
        const subscribers = await deps.subscriptions.listByLink(rssLink)
        const created = await deps.userPosts.addMissing(
            postsForSubscribers(
                subscribers,
                newPosts,
                attemptedSource.refresh.catchingUp,
            ),
        )
        // In the same transaction, so a crawl's Posts and their notifications commit together.
        return {
            newPosts,
            discovery: await deps.newPosts?.record(created, subscribers),
        }
    })
    const own = new Set([...before, ...newPosts.map((post) => post.id)])

    return {
        posts: posts.filter((post) => own.has(post.id)),
        newPosts,
        storedSource,
        discovery,
        retryAt: fetched.retryAt,
        unfinished: fetched.unfinished,
    }
}

type RefreshResult = {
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
 * Overlapping refreshes of one Source share a single run.
 */
export async function refreshPostsAndSource(
    rssLink: string,
    deps: RefreshSourceDeps,
    mode: RefreshMode,
    now = new Date(),
): Promise<RefreshResult> {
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
            if (
                source.lastFetchAt.getTime() === 0 &&
                source.refresh.state.error
            )
                return {
                    error: new SourceUnavailable(source.refresh.state.error),
                }
            return {
                posts: await deps.posts.listByLink(rssLink),
                source: existing ?? undefined,
                joined: joined && existing?.refresh.state.error === undefined,
            }
        }
        const attempted = source.refresh.attempt(now, mode)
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
            const {
                posts,
                newPosts,
                storedSource,
                discovery,
                retryAt,
                unfinished,
            } = await fetchAndStoreSource(attemptedSource, deps)
            const policy = attempted
                .succeeded(now, newPosts.length > 0, mode, retryAt)
                .continuing(unfinished)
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
                        (await countsAgainst(source, error, deps)),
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
            ? await deps.sources.serializeRefresh(rssLink, work)
            : await deps.transaction(work)
        if (result.finalSource)
            // After commit, so a reader that reloads sees the stored outcome.
            await publishRefreshState(
                deps.events,
                rssLink,
                "error" in result ? "failed" : "succeeded",
                result.finalSource,
            )
        if ("error" in result) throw result.error
        // Outside the refresh lock; the request never rejects.
        const imageOrigins = "imageOrigins" in result ? result.imageOrigins : []
        if (imageOrigins && imageOrigins.length > 0)
            await deps.images?.request(imageOrigins, {
                uses: "uses" in result ? result.uses : undefined,
            })
        // After commit and outside the lock; announcing never rejects.
        const discovery = "discovery" in result ? result.discovery : undefined
        if (discovery) await deps.newPosts?.announce(discovery)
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
