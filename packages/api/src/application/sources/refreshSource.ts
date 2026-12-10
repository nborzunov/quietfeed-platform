import {
    SourceUnavailable,
    type RefreshMode,
} from "../../domain/sources/refreshPolicy.js"
import { crawlPosts, firstCopies } from "../../domain/posts/newestPosts.js"
import type { Post } from "../../domain/posts/post.js"
import { DEFAULT_OLDER_POSTS_CAP } from "../../domain/sources/sourceHistory.js"
import type { PostRepository } from "../../domain/posts/postRepository.js"
import {
    Source,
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
    postImageOrigins,
    sourceImageOrigins,
} from "../../domain/images/imageOrigins.js"
import type { Transaction } from "../transaction.js"
import type { NewPostsHook } from "../notifications/newPostNotifications.js"
import { publishRefreshState, type RefreshEvents } from "./refreshEvents.js"

export class InvalidRssLink extends Error {
    constructor() {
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
    /**
     * Most Posts one crawl stores (`OLDER_POSTS_CAP`): the feed's newest, by
     * `crawlPosts`; defaults to `DEFAULT_OLDER_POSTS_CAP`.
     */
    olderPostsCap?: number
}

async function fetchAndStoreSource(
    attemptedSource: Source,
    deps: RefreshSourceDeps,
) {
    const { rssLink } = attemptedSource
    let fetched
    try {
        fetched = await deps.feeds.fetch(rssLink, {
            existingSourceImageUrl: attemptedSource.imageUrl,
        })
    } catch (error) {
        if (
            error instanceof SourceUnavailable ||
            error instanceof UnreadableYouTubeChannel ||
            error instanceof UnreadableSpotifyShow
        )
            throw error
        throw new InvalidRssLink()
    }

    // The same Posts every time, so the ones left out never come back as new.
    const cap = deps.olderPostsCap ?? DEFAULT_OLDER_POSTS_CAP
    const listed = fetched.items.map((item) => fetchedPost(rssLink, item))
    const before = await deps.posts.storedIds(
        rssLink,
        listed.map((post) => post.id),
    )
    const floor = await deps.posts.newestPublishedAt(rssLink, cap)
    const posts = crawlPosts(listed, cap, {
        stored: before,
        ...(floor ? { floor } : {}),
    })

    const storedSource = attemptedSource.recordFetch({
        title: fetched.title,
        kind: fetched.kind,
        // Missing Source artwork clears the old value.
        imageUrl: fetched.imageUrl ?? null,
        fetchedAt: fetched.fetchedAt,
    })
    const { newPosts, discovery } = await deps.transaction(async () => {
        await deps.sources.save(storedSource)
        // New to this Source: a Post another Source stored first stays there.
        // Stored Posts the cap left out still take the feed's corrections;
        // they are not new, so `saveAll` never returns them.
        const kept = new Set(posts.map((post) => post.id))
        const newPosts = await deps.posts.saveAll([
            ...posts,
            ...firstCopies(listed).filter(
                (post) => before.has(post.id) && !kept.has(post.id),
            ),
        ])
        const subscribers = await deps.subscriptions.listByLink(rssLink)
        const created = await deps.userPosts.addMissing(
            postsForSubscribers(subscribers, newPosts),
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
    }
}

type RefreshResult = { posts: Post[]; source?: Source }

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
        if (
            overlapped ||
            (existing?.refresh.state.completedAt ?? -Infinity) >= requestedAt ||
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
            const { posts, newPosts, storedSource, discovery } =
                await fetchAndStoreSource(attemptedSource, deps)
            const policy = attempted
                .succeeded(now, newPosts.length > 0, mode)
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
            return { posts, imageOrigins, discovery, finalSource }
        } catch (error) {
            const policy = attempted
                .failed(
                    now,
                    error instanceof Error ? error.message : "Refresh failed",
                    error instanceof SourceUnavailable
                        ? error.retryAt
                        : undefined,
                    error instanceof SourceUnavailable && error.removed,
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
            await deps.images?.request(imageOrigins)
        // After commit and outside the lock; announcing never rejects.
        const discovery = "discovery" in result ? result.discovery : undefined
        if (discovery) await deps.newPosts?.announce(discovery)
        return {
            posts: result.posts,
            source: result.finalSource ?? result.source,
        }
    })()
    requests.set(rssLink, request)
    try {
        return await request
    } finally {
        requests.delete(rssLink)
    }
}
