import type { z } from "zod"
import { toggleCollection } from "../application/userPosts/toggleCollection.js"
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import type { FastifyReply, FastifyRequest } from "fastify"
import rateLimit from "@fastify/rate-limit"
import { subscribeToSource } from "../application/subscriptions/subscribeToSource.js"
import { unsubscribeFromSource } from "../application/subscriptions/unsubscribeFromSource.js"
import { getTimeline } from "../application/timeline/getTimeline.js"
import { previewFeed } from "../application/feeds/previewFeed.js"
import { refreshPostsAndSource } from "../application/sources/refreshSource.js"
import {
    getPostContract,
    getTimelineContract,
    getUnreadTotalContract,
    listPostsContract,
    markListReadContract,
    markPostsUnreadContract,
    POST_LIST_PAGE_SIZE,
    previewFeedContract,
    reachListEndContract,
    refreshFeedContract,
    savePlaybackContract,
    setPostReadContract,
    subscribeContract,
    toggleCollectionContract,
    unreadAmongContract,
    unsubscribeContract,
    type postListQuery,
} from "./contracts/index.js"
import {
    listPosts,
    markListRead,
    markPostsUnread,
    openPost,
    reachListEnd,
    type PostListRequest,
    type PostListRequestScope,
} from "../application/posts/postLists.js"
import { InvalidPostList } from "../domain/posts/postList.js"
import { postSummaryView, publicationText } from "./postViews.js"
import { unreadAmong } from "../application/userPosts/unreadAmong.js"
import { toggleUserPostRead } from "../application/userPosts/toggleUserPostRead.js"
import { saveUserPostPlayback } from "../application/userPosts/saveUserPostPlayback.js"
import { NotSubscribed } from "../domain/subscriptions/subscription.js"
import { FORBIDDEN, RATE_LIMITED, SIGNED_OUT } from "./errors.js"
import { refreshStateView } from "../application/sources/refreshEvents.js"
import type { UserRepository } from "../domain/users/userRepository.js"
import type { SourceRepository } from "../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../domain/subscriptions/subscriptionRepository.js"
import type { PostRepository } from "../domain/posts/postRepository.js"
import type { UserPostRepository } from "../domain/userPosts/userPostRepository.js"
import type { TopicRepository } from "../domain/topics/topicRepository.js"
import type { FeedFetcher } from "../application/feeds/feedFetcher.js"
import type { Transaction } from "../application/transaction.js"
import type { SourceLinkResolver } from "../application/sources/resolveSourceLink.js"
import type { ImageArchiveRequests } from "../application/images/imageArchive.js"
import type { NewPostsHook } from "../application/notifications/newPostNotifications.js"
import type { OlderPostsHook } from "../application/sources/olderPosts.js"
import type { SiteWaitRepository } from "../domain/sources/siteWaitRepository.js"
import type { SourceHistoryRepository } from "../domain/sources/sourceHistoryRepository.js"
import type { NotificationReadDeps } from "../application/notifications/notificationFeed.js"
import {
    ownImageUrl,
    type ArchivedImageReader,
} from "../application/images/archivedImages.js"

export type FeedDeps = {
    sources: SourceRepository
    subscriptions: SubscriptionRepository
    posts: PostRepository
    userPosts: UserPostRepository
    users: UserRepository
    /** Resolves a Topic's Post list. */
    topics: TopicRepository
    feeds: FeedFetcher
    transaction: Transaction
    /** Resolves a pasted link, asking its platform: preview and subscribe. */
    sourceLinks: SourceLinkResolver
    /** Resolves the link of a Source already followed; `sourceLinks` by default. */
    followedLinks?: SourceLinkResolver
    /** Queues archiving of newly ingested images; `noImageArchive` when the archive is off. */
    images: ImageArchiveRequests
    /** Ready archives for responses; `noArchivedImages` when the archive is off. */
    archivedImages: ArchivedImageReader
    /** Notifies readers of new Posts after a refresh. */
    newPosts: NewPostsHook
    /** Starts loading a Source's older Posts on its first Subscription. */
    olderPosts: OlderPostsHook
    siteWaits: SiteWaitRepository
    /** Where each Source's older-Posts load stands, for `GET /feed`. */
    sourceHistories: Pick<SourceHistoryRepository, "statesByLinks" | "find">
} & NotificationReadDeps

type PostListQuery = z.output<typeof postListQuery>

function missing(message: string): never {
    throw new InvalidPostList(message)
}

/** Widths requested for Post thumbnails and Source artwork. */
const POST_IMAGE_SIZE = 480
const SOURCE_IMAGE_SIZE = 160

/*
 * Domain errors (invalid links, unreadable Sources, missing Posts, not
 * subscribed…) propagate to `registerErrorHandling`, which maps each one to its
 * status and `failure` code.
 */

const previewWindows = [
    { max: 50, timeWindow: "1 hour" },
    { max: 100, timeWindow: "12 hours" },
    { max: 150, timeWindow: "24 hours" },
] as const

function previewUserId(request: FastifyRequest): string | undefined {
    const body = request.body
    if (typeof body !== "object" || body === null || !("userId" in body))
        return undefined
    if (typeof body.userId !== "string") return undefined
    const userId = body.userId.trim()
    return userId.length > 0 ? userId : undefined
}

type PreviewLimitCheck = (
    request: FastifyRequest,
) => Promise<
    { isAllowed: true } | { isAllowed: false; isExceeded: boolean; ttl: number }
>

async function limitPreview(
    request: FastifyRequest,
    reply: FastifyReply,
    checks: PreviewLimitCheck[],
) {
    if (!previewUserId(request)) return

    let retryInMs = 0
    for (const check of checks) {
        const result = await check(request)
        if (!result.isAllowed && result.isExceeded) {
            retryInMs = Math.max(retryInMs, result.ttl)
        }
    }
    if (retryInMs === 0) return

    const retryAfterSeconds = Math.max(1, Math.ceil(retryInMs / 1000))
    return reply
        .header("retry-after", String(retryAfterSeconds))
        .code(429)
        .send({
            error: RATE_LIMITED.error,
            retryAt: new Date(Date.now() + retryInMs).toISOString(),
        })
}

export function feedRoutes(
    deps: FeedDeps,
    sessionUserId: (token: string | undefined) => Promise<string | undefined>,
): FastifyPluginAsyncZod {
    const followedLinks = deps.followedLinks ?? deps.sourceLinks
    return async (app) => {
        await app.register(rateLimit, { global: false })
        app.addHook("preHandler", async (request, reply) => {
            const userId = await sessionUserId(request.cookies.session)
            if (!userId) return reply.code(401).send(SIGNED_OUT)
            const input =
                request.method === "GET" || request.method === "DELETE"
                    ? request.query
                    : request.body
            if (
                typeof input !== "object" ||
                !input ||
                !("userId" in input) ||
                input.userId !== userId
            ) {
                return reply.code(403).send(FORBIDDEN)
            }
            reply.header("cache-control", "no-store")
        })
        const checkPreviewLimit = previewWindows.map((window) =>
            app.createRateLimit({
                max: window.max,
                timeWindow: window.timeWindow,
                keyGenerator: (request) => previewUserId(request) ?? request.ip,
            }),
        )

        app.route({
            ...refreshFeedContract,
            handler: async (request) => {
                const rssLink = await followedLinks.resolve(
                    request.body.rawRssLink,
                )
                if (
                    !(await deps.subscriptions.find(
                        request.body.userId,
                        rssLink,
                    ))
                )
                    throw new NotSubscribed()
                const { source, refreshed } = await refreshPostsAndSource(
                    rssLink,
                    deps,
                    "manual",
                )
                // Within the cooldown the Source was not asked, so its older
                // Posts are not either; nor while the platform asks for a wait.
                if (refreshed && !source?.refresh.waiting(new Date()))
                    await deps.olderPosts.retry(rssLink)
                return {
                    ok: true as const,
                    lastFetchAt: source?.lastFetchAt.toISOString(),
                    refresh: source
                        ? refreshStateView(source.refresh.state)
                        : undefined,
                }
            },
        })

        app.route({
            ...unreadAmongContract,
            handler: async (request) => ({
                ok: true as const,
                unread: await unreadAmong(request.body, deps),
            }),
        })

        app.route({
            ...toggleCollectionContract,
            handler: async (request) => {
                const post = await toggleCollection(request.body, deps)
                return {
                    ok: true as const,
                    postId: post.postId,
                    favoriteAt: post.favoriteAt?.toISOString(),
                    laterAt: post.laterAt?.toISOString(),
                }
            },
        })

        app.route({
            ...subscribeContract,
            handler: async (request) => {
                const subscription = await subscribeToSource(request.body, deps)
                return { ok: true as const, rssLink: subscription.rssLink }
            },
        })

        app.route({
            ...previewFeedContract,
            preHandler: async (request, reply) =>
                limitPreview(request, reply, checkPreviewLimit),
            handler: async (request) => {
                const preview = await previewFeed(request.body, deps)
                return {
                    ok: true as const,
                    rssLink: preview.rssLink,
                    feedTitle: preview.title,
                    kind: preview.kind,
                    lastFetchAt: preview.lastFetchAt?.toISOString(),
                    posts: preview.posts.map(
                        ({ archivedImage, publishedAt, ...post }) => ({
                            ...post,
                            pubDate: publicationText(publishedAt),
                            imageUrl: ownImageUrl(
                                { imageUrl: post.imageUrl, archivedImage },
                                POST_IMAGE_SIZE,
                            ),
                        }),
                    ),
                }
            },
        })

        app.route({
            ...unsubscribeContract,
            handler: async (request) => {
                const subscription = await unsubscribeFromSource(
                    {
                        userId: request.query.userId,
                        rawRssLink: request.query.rawRssLink,
                    },
                    { ...deps, sourceLinks: followedLinks },
                )
                return { ok: true as const, rssLink: subscription.rssLink }
            },
        })

        app.route({
            ...getTimelineContract,
            // A Subscription without its Source (MissingSource) is a data fault: 500, logged.
            handler: async (request) => {
                const feeds = await getTimeline(
                    { userId: request.query.userId },
                    deps,
                )
                return {
                    ok: true as const,
                    feeds: feeds.map((item) => ({
                        rssLink: item.rssLink,
                        feedTitle: item.title,
                        kind: item.kind,
                        imageUrl: ownImageUrl(item, SOURCE_IMAGE_SIZE),
                        lastFetchAt: item.lastFetchAt?.toISOString(),
                        refresh: item.refresh
                            ? refreshStateView(item.refresh)
                            : undefined,
                        latestPostAt: item.latestPostAt,
                        subscribedAt: item.subscribedAt,
                        postCount: item.postCount,
                        unreadCount: item.unreadCount,
                        notify: item.notify,
                        notifyEmail: item.notifyEmail,
                        olderPosts: item.olderPosts,
                        partialHistory: item.partialHistory,
                    })),
                }
            },
        })

        /** The list a query names, with its canonical Source link. */
        async function listOf(query: PostListQuery): Promise<PostListRequest> {
            const scope: PostListRequestScope =
                query.list === "subscription"
                    ? {
                          list: "subscription",
                          rssLink: await followedLinks.resolve(
                              query.rssLink ??
                                  missing(
                                      "A Subscription list needs its Source",
                                  ),
                          ),
                      }
                    : query.list === "topic"
                      ? {
                            list: "topic",
                            topicId:
                                query.topicId ??
                                missing("A Topic list needs its Topic"),
                        }
                      : { list: query.list }
            return {
                userId: query.userId,
                scope,
                filters: {
                    kind: query.kind,
                    search: query.search,
                    unreadOnly: query.unread,
                    favoritesOnly: query.favorites,
                    rssLink: query.source,
                },
            }
        }

        app.route({
            ...reachListEndContract,
            handler: async (request) => {
                const { userId, list, rssLink, topicId } = request.body
                const loading = await reachListEnd(
                    {
                        userId,
                        scope:
                            list === "subscription"
                                ? {
                                      list,
                                      rssLink: await followedLinks.resolve(
                                          rssLink ??
                                              missing(
                                                  "A Subscription list needs its Source",
                                              ),
                                      ),
                                  }
                                : {
                                      list,
                                      topicId:
                                          topicId ??
                                          missing(
                                              "A Topic list needs its Topic",
                                          ),
                                  },
                    },
                    deps,
                )
                return { ok: true as const, loading }
            },
        })

        app.route({
            ...listPostsContract,
            handler: async (request) => {
                const { order, cursor, ...query } = request.query
                const page = await listPosts(
                    {
                        ...(await listOf(query)),
                        order,
                        page: { cursor, limit: POST_LIST_PAGE_SIZE },
                    },
                    deps,
                )
                return {
                    ok: true as const,
                    posts: page.items.map((item) =>
                        postSummaryView(item, POST_IMAGE_SIZE),
                    ),
                    nextCursor: page.nextCursor,
                    endCursor: page.endCursor,
                    ...(page.first
                        ? {
                              foundBefore: page.first.foundBefore.toISOString(),
                              count: page.first.count,
                              listCount: page.first.listCount,
                          }
                        : {}),
                }
            },
        })

        app.route({
            ...getPostContract,
            handler: async (request) => {
                const post = await openPost(request.query, deps)
                return {
                    ok: true as const,
                    post: {
                        ...postSummaryView(post, POST_IMAGE_SIZE),
                        content: post.content,
                    },
                }
            },
        })

        app.route({
            ...markListReadContract,
            handler: async (request) => {
                const { foundBefore, favorites, ...query } = request.body
                const list = await listOf({
                    ...query,
                    unread: true,
                    favorites: favorites ?? false,
                })
                const marked = await markListRead(
                    { ...list, foundBefore: new Date(foundBefore) },
                    deps,
                )
                return { ok: true as const, ...marked }
            },
        })

        app.route({
            ...markPostsUnreadContract,
            handler: async (request) => {
                const marked = await markPostsUnread(request.body, deps)
                return { ok: true as const, count: marked.count }
            },
        })

        app.route({
            ...getUnreadTotalContract,
            handler: async (request) => ({
                ok: true as const,
                unreadTotal: await deps.userPosts.countUnreadTotal(
                    request.query.userId,
                ),
            }),
        })

        app.route({
            ...savePlaybackContract,
            handler: async (request) => {
                const { userPost, finished } = await saveUserPostPlayback(
                    request.body,
                    deps,
                )
                const { playback } = userPost
                if (!playback) throw new Error("The saved position was lost")
                return {
                    ok: true as const,
                    postId: userPost.postId,
                    read: userPost.readState === "read",
                    finished,
                    playback: {
                        position: playback.position,
                        duration: playback.duration,
                    },
                }
            },
        })

        app.route({
            ...setPostReadContract,
            handler: async (request) => {
                const userPost = await toggleUserPostRead(request.body, deps)
                return {
                    ok: true as const,
                    postId: userPost.postId,
                    read: userPost.readState === "read",
                }
            },
        })
    }
}
