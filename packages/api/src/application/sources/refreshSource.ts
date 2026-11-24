import {
    SourceUnavailable,
    type RefreshMode,
} from "../../domain/sources/refreshPolicy.js"
import { Post } from "../../domain/posts/post.js"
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
import type { ImageArchiveRequests } from "../images/imageArchive.js"
import {
    postImageOrigins,
    sourceImageOrigins,
} from "../../domain/images/imageOrigins.js"
import type { Transaction } from "../transaction.js"
import type {
    NewPostsDiscovery,
    NewPostsHook,
} from "../notifications/newPostNotifications.js"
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
}

async function fetchAndStoreSource(
    rssLink: string,
    deps: RefreshSourceDeps,
): Promise<{ posts: Post[]; discovery?: NewPostsDiscovery }> {
    const existing = await deps.sources.findByLink(rssLink)
    let fetched
    try {
        fetched = await deps.feeds.fetch(rssLink, {
            existingSourceImageUrl: existing?.imageUrl,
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

    const posts = fetched.items.map(
        (item) =>
            new Post({
                id: item.id,
                rssLink,
                title: item.title,
                link: item.link,
                pubDate: item.pubDate,
                content: item.content,
                contentSnippet: item.contentSnippet,
                summary: item.summary,
                imageUrl: item.imageUrl,
            }),
    )

    const discovery = await deps.transaction(async () => {
        if (existing) {
            await deps.sources.save(
                existing.recordFetch({
                    title: fetched.title,
                    kind: fetched.kind,
                    // Replace legacy post-derived thumbnails; missing source artwork clears the old value.
                    imageUrl: fetched.imageUrl ?? null,
                    fetchedAt: fetched.fetchedAt,
                }),
            )
        } else {
            await deps.sources.save(
                new Source({
                    rssLink,
                    title: fetched.title,
                    kind: fetched.kind,
                    imageUrl: fetched.imageUrl,
                    lastFetchAt: fetched.fetchedAt,
                }),
            )
        }
        await deps.posts.saveAll(posts)
        const subscribers = await deps.subscriptions.listByLink(rssLink)
        const created = await deps.userPosts.addMissing(
            postsForSubscribers(subscribers, posts),
        )
        // In the same transaction, so a crawl's Posts and their notifications commit together.
        return deps.newPosts?.record(created, subscribers)
    })

    return { posts, discovery }
}

const running = new WeakMap<SourceRepository, Map<string, Promise<Post[]>>>()
export async function refreshSource(
    rssLink: string,
    deps: RefreshSourceDeps,
    mode: RefreshMode = "preview",
    now = new Date(),
): Promise<Post[]> {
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
            return { posts: await deps.posts.listByLink(rssLink) }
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
            const before = new Set(
                (await deps.posts.listByLink(rssLink)).map((post) => post.id),
            )
            const { posts, discovery } = await fetchAndStoreSource(
                rssLink,
                deps,
            )
            const loaded = await deps.sources.findByLink(rssLink)
            if (!loaded) throw new Error("Source was not stored")
            const policy = attempted
                .succeeded(
                    now,
                    posts.some((post) => !before.has(post.id)),
                    mode,
                )
                .completed(performance.timeOrigin + performance.now())
            await deps.sources.save(
                new Source({ ...loaded, refreshState: policy.state }),
            )
            const imageOrigins = [
                ...sourceImageOrigins(loaded),
                ...posts
                    .filter((post) => !before.has(post.id))
                    .flatMap(postImageOrigins),
            ]
            return { posts, imageOrigins, discovery, attempted: true }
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
            await deps.sources.save(
                new Source({ ...source, refreshState: policy.state }),
            )
            return { error, attempted: true }
        }
    }
    const request = (async () => {
        const result = deps.sources.serializeRefresh
            ? await deps.sources.serializeRefresh(rssLink, work)
            : await deps.transaction(work)
        if ("attempted" in result)
            // After commit, so a reader that reloads sees the stored outcome.
            await publishRefreshState(
                deps.events,
                rssLink,
                "error" in result ? "failed" : "succeeded",
                await deps.sources.findByLink(rssLink).catch(() => null),
            )
        if ("error" in result) throw result.error
        // Outside the refresh lock; the request never rejects.
        const imageOrigins = "imageOrigins" in result ? result.imageOrigins : []
        if (imageOrigins && imageOrigins.length > 0)
            await deps.images?.request(imageOrigins)
        // After commit and outside the lock; announcing never rejects.
        const discovery = "discovery" in result ? result.discovery : undefined
        if (discovery) await deps.newPosts?.announce(discovery)
        return result.posts
    })()
    requests.set(rssLink, request)
    try {
        return await request
    } finally {
        requests.delete(rssLink)
    }
}
