import { z } from "zod"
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
    getUnreadTotalContract,
    listPostsContract,
    markListReadContract,
    markPostsUnreadContract,
    POST_LIST_PAGE_SIZE,
    reachListEndContract,
    savePlaybackContract,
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
import { toggleUserPostRead } from "../application/userPosts/toggleUserPostRead.js"
import { saveUserPostPlayback } from "../application/userPosts/saveUserPostPlayback.js"
import { NotSubscribed } from "../domain/subscriptions/subscription.js"
import { failure } from "./contracts/common.js"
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
import { PARTIAL_HISTORIES } from "../domain/sources/sourceLink.js"
import type { OlderPostsHook } from "../application/sources/olderPosts.js"
import type { SourceHistoryRepository } from "../domain/sources/sourceHistoryRepository.js"
import { SOURCE_HISTORY_STATES } from "../domain/sources/sourceHistory.js"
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
    /** Queues archiving of newly ingested images; absent means no archive. */
    images?: ImageArchiveRequests
    /** Ready archives for responses; absent means provider URLs. */
    archivedImages?: ArchivedImageReader
    /** Notifies readers of new Posts after a refresh; absent means no notifications. */
    newPosts?: NewPostsHook
    /** Starts loading a Source's older Posts on its first Subscription; absent means none. */
    olderPosts?: OlderPostsHook
    /** Where each Source's older-Posts load stands, for `GET /feed`. */
    sourceHistories: Pick<SourceHistoryRepository, "statesByLinks" | "find">
} & Partial<NotificationReadDeps>

type PostListQuery = z.output<typeof postListQuery>

function missing(message: string): never {
    throw new InvalidPostList(message)
}

/** Widths requested for Post thumbnails and Source artwork. */
const POST_IMAGE_SIZE = 480
const SOURCE_IMAGE_SIZE = 160

const sourceKind = z.enum(["video", "podcast", "posts"])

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

        app.post(
            "/feed/refresh",
            {
                schema: {
                    body: z.object({
                        userId: z.string(),
                        rawRssLink: z.string(),
                    }),
                },
            },
            async (request) => {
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
                    await deps.olderPosts?.retry(rssLink)
                return {
                    ok: true,
                    lastFetchAt: source?.lastFetchAt,
                    refresh: source
                        ? refreshStateView(source.refresh.state)
                        : undefined,
                }
            },
        )

        app.post(
            "/feed/items/collection",
            {
                schema: {
                    body: z.object({
                        userId: z.string(),
                        postId: z.string(),
                        collection: z.enum(["favorite", "later"]),
                    }),
                },
            },
            async (request) => {
                const post = await toggleCollection(request.body, deps)
                return {
                    ok: true,
                    postId: post.postId,
                    favoriteAt: post.favoriteAt,
                    laterAt: post.laterAt,
                }
            },
        )

        app.post(
            "/feed",
            {
                schema: {
                    body: z.object({
                        userId: z.string(),
                        rawRssLink: z.string(),
                    }),
                    response: {
                        200: z.object({
                            ok: z.literal(true),
                            rssLink: z.string(),
                        }),
                        400: failure,
                        409: failure,
                        422: failure,
                    },
                },
            },
            async (request) => {
                const subscription = await subscribeToSource(request.body, deps)
                return { ok: true as const, rssLink: subscription.rssLink }
            },
        )

        app.post(
            "/feed/preview",
            {
                preHandler: async (request, reply) =>
                    limitPreview(request, reply, checkPreviewLimit),
                schema: {
                    body: z.object({
                        userId: z.string(),
                        rawRssLink: z.string(),
                    }),
                    response: {
                        200: z.object({
                            ok: z.literal(true),
                            rssLink: z.string(),
                            feedTitle: z.string().optional(),
                            kind: sourceKind.optional(),
                            lastFetchAt: z.string().optional(),
                            posts: z.array(
                                z.object({
                                    postId: z.string(),
                                    title: z.string(),
                                    link: z.string(),
                                    pubDate: z.string(),
                                    contentSnippet: z.string(),
                                    imageUrl: z.string().optional(),
                                }),
                            ),
                        }),
                        400: failure,
                        422: failure,
                        429: failure.extend({ retryAt: z.string() }),
                    },
                },
            },
            async (request) => {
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
        )

        app.delete(
            "/feed",
            {
                schema: {
                    querystring: z.object({
                        userId: z.string(),
                        rawRssLink: z.string(),
                    }),
                    response: {
                        200: z.object({
                            ok: z.literal(true),
                            rssLink: z.string(),
                        }),
                        400: failure,
                    },
                },
            },
            async (request) => {
                const subscription = await unsubscribeFromSource(
                    {
                        userId: request.query.userId,
                        rawRssLink: request.query.rawRssLink,
                    },
                    { ...deps, sourceLinks: followedLinks },
                )
                return { ok: true as const, rssLink: subscription.rssLink }
            },
        )

        app.get(
            "/feed",
            {
                schema: {
                    querystring: z.object({
                        userId: z.string(),
                    }),
                    response: {
                        200: z.object({
                            ok: z.literal(true),
                            feeds: z.array(
                                z.object({
                                    rssLink: z.string(),
                                    feedTitle: z.string().optional(),
                                    kind: sourceKind.optional(),
                                    imageUrl: z.string().optional(),
                                    lastFetchAt: z.string().optional(),
                                    refresh: z
                                        .object({
                                            retryAt: z.number().optional(),
                                            error: z.string().optional(),
                                            dueAt: z.number().optional(),
                                            manualAt: z.number().optional(),
                                        })
                                        .optional(),
                                    latestPostAt: z.string().optional(),
                                    subscribedAt: z.string().optional(),
                                    postCount: z.number(),
                                    unreadCount: z.number(),
                                    notify: z.boolean(),
                                    notifyEmail: z.boolean(),
                                    /** Loading the Source's older Posts; `loading` shows as refreshing. */
                                    olderPosts: z
                                        .enum(SOURCE_HISTORY_STATES)
                                        .optional(),
                                    /** The platform keeps only part of the Source's history. */
                                    partialHistory: z
                                        .enum(PARTIAL_HISTORIES)
                                        .optional(),
                                }),
                            ),
                        }),
                    },
                },
            },
            // A Subscription without its Source (MissingSource) is a data fault: 500, logged.
            async (request) => {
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
        )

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
                    { ...deps, now: deps.now ?? (() => new Date()) },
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

        app.post(
            "/feed/items/read",
            {
                schema: {
                    body: z.object({
                        userId: z.string(),
                        postId: z.string(),
                        /** Sets this read state; without it, the state toggles. */
                        read: z.boolean().optional(),
                    }),
                    response: {
                        200: z.object({
                            ok: z.literal(true),
                            postId: z.string(),
                            read: z.boolean(),
                        }),
                        400: failure,
                        404: failure,
                    },
                },
            },
            async (request) => {
                const userPost = await toggleUserPostRead(request.body, deps)
                return {
                    ok: true as const,
                    postId: userPost.postId,
                    read: userPost.readState === "read",
                }
            },
        )
    }
}
