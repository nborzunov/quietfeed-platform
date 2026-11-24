import { z } from "zod"
import { toggleCollection } from "../application/userPosts/toggleCollection.js"
import { getCollection } from "../application/feeds/getCollection.js"
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import type { FastifyReply, FastifyRequest } from "fastify"
import rateLimit from "@fastify/rate-limit"
import { subscribeToSource } from "../application/subscriptions/subscribeToSource.js"
import { unsubscribeFromSource } from "../application/subscriptions/unsubscribeFromSource.js"
import { getTimeline } from "../application/timeline/getTimeline.js"
import { getFeed } from "../application/feeds/getFeed.js"
import { previewFeed } from "../application/feeds/previewFeed.js"
import { refreshSourceWithState } from "../application/sources/refreshSource.js"
import { getUnreadTotalContract } from "./contracts/index.js"
import { toggleUserPostRead } from "../application/userPosts/toggleUserPostRead.js"
import { NotSubscribed } from "../domain/subscriptions/subscription.js"
import { failure } from "./contracts/common.js"
import { FORBIDDEN, RATE_LIMITED, SIGNED_OUT } from "./errors.js"
import { refreshStateView } from "../application/sources/refreshEvents.js"
import type { UserRepository } from "../domain/users/userRepository.js"
import type { SourceRepository } from "../domain/sources/sourceRepository.js"
import type { SubscriptionRepository } from "../domain/subscriptions/subscriptionRepository.js"
import type { PostRepository } from "../domain/posts/postRepository.js"
import type { UserPostRepository } from "../domain/userPosts/userPostRepository.js"
import type { FeedFetcher } from "../application/feeds/feedFetcher.js"
import type { Transaction } from "../application/transaction.js"
import type { SourceLinkResolver } from "../application/sources/resolveSourceLink.js"
import type { ImageArchiveRequests } from "../application/images/imageArchive.js"
import type { NewPostsHook } from "../application/notifications/newPostNotifications.js"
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
    feeds: FeedFetcher
    transaction: Transaction
    sourceLinks: SourceLinkResolver
    /** Queues archiving of newly ingested images; absent means no archive. */
    images?: ImageArchiveRequests
    /** Ready archives for responses; absent means provider URLs. */
    archivedImages?: ArchivedImageReader
    /** Notifies readers of new Posts after a refresh; absent means no notifications. */
    newPosts?: NewPostsHook
} & Partial<NotificationReadDeps>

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
            message: "You've checked many links recently. Try again later.",
            retryAt: new Date(Date.now() + retryInMs).toISOString(),
        })
}

export function feedRoutes(
    deps: FeedDeps,
    sessionUserId: (token: string | undefined) => Promise<string | undefined>,
): FastifyPluginAsyncZod {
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
                const rssLink = await deps.sourceLinks.resolve(
                    request.body.rawRssLink,
                )
                if (
                    !(await deps.subscriptions.find(
                        request.body.userId,
                        rssLink,
                    ))
                )
                    throw new NotSubscribed()
                const { source } = await refreshSourceWithState(
                    rssLink,
                    deps,
                    "manual",
                )
                return {
                    ok: true,
                    lastFetchAt: source?.lastFetchAt,
                    refresh: source
                        ? refreshStateView(source.refresh.state)
                        : undefined,
                }
            },
        )

        app.get(
            "/feed/collection",
            {
                schema: {
                    querystring: z.object({
                        userId: z.string(),
                        collection: z.enum(["favorite", "later"]),
                    }),
                },
            },
            async (request) => {
                const userPosts = await getCollection(request.query, deps)
                return {
                    ok: true,
                    userPosts: userPosts.map(({ archivedImage, ...post }) => {
                        const imageUrl = ownImageUrl(
                            { imageUrl: post.imageUrl, archivedImage },
                            POST_IMAGE_SIZE,
                        )
                        return { ...post, ...(imageUrl ? { imageUrl } : {}) }
                    }),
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
                    posts: preview.posts.map(({ archivedImage, ...post }) => ({
                        ...post,
                        imageUrl: ownImageUrl(
                            { imageUrl: post.imageUrl, archivedImage },
                            POST_IMAGE_SIZE,
                        ),
                    })),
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
                    deps,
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
                    })),
                }
            },
        )

        app.get(
            "/feed/items",
            {
                schema: {
                    querystring: z.object({
                        userId: z.string(),
                        rawRssLink: z.string(),
                    }),
                    response: {
                        200: z.object({
                            ok: z.literal(true),
                            userPosts: z.array(
                                z.object({
                                    postId: z.string(),
                                    rssLink: z.string(),
                                    title: z.string().optional(),
                                    link: z.string(),
                                    pubDate: z.string(),
                                    content: z.string(),
                                    contentSnippet: z.string(),
                                    imageUrl: z.string().optional(),
                                    read: z.boolean(),
                                    favoriteAt: z.string().optional(),
                                    laterAt: z.string().optional(),
                                }),
                            ),
                        }),
                        400: failure,
                    },
                },
            },
            async (request) => {
                const userPosts = await getFeed(
                    {
                        userId: request.query.userId,
                        rawRssLink: request.query.rawRssLink,
                    },
                    deps,
                )
                return {
                    ok: true as const,
                    userPosts: userPosts.map((item) => ({
                        postId: item.postId,
                        rssLink: item.rssLink,
                        title: item.title,
                        link: item.link,
                        pubDate: item.pubDate,
                        content: item.content,
                        contentSnippet: item.contentSnippet,
                        imageUrl: ownImageUrl(item, POST_IMAGE_SIZE),
                        read: item.read,
                        favoriteAt: item.favoriteAt?.toISOString(),
                        laterAt: item.laterAt?.toISOString(),
                    })),
                }
            },
        )

        app.route({
            ...getUnreadTotalContract,
            handler: async (request) => ({
                ok: true as const,
                unreadTotal: await deps.userPosts.countUnreadTotal(
                    request.query.userId,
                ),
            }),
        })

        app.post(
            "/feed/items/read",
            {
                schema: {
                    body: z.object({
                        userId: z.string(),
                        postId: z.string(),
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
