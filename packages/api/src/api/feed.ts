import { SourceUnavailable } from "../domain/sources/refreshPolicy.js"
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
import { refreshSource } from "../application/sources/refreshSource.js"
import { InvalidRssLink } from "../application/sources/refreshSource.js"
import { getUnreadTotalContract } from "./contracts/index.js"
import { toggleUserPostRead } from "../application/userPosts/toggleUserPostRead.js"
import {
    InvalidRawRssLink,
    InvalidSpotifyShow,
    InvalidYouTubeChannel,
    MissingSource,
    SourceNotLoaded,
    UnreadableSpotifyShow,
    UnreadableYouTubeChannel,
} from "../domain/sources/source.js"
import {
    AlreadySubscribed,
    InvalidSubscription,
    NotSubscribed,
} from "../domain/subscriptions/subscription.js"
import { MissingUserPost } from "../domain/userPosts/userPost.js"
import { MissingUser } from "../domain/users/user.js"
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

function rejectedLink(error: unknown): error is Error {
    return (
        error instanceof SourceUnavailable ||
        error instanceof InvalidRawRssLink ||
        error instanceof InvalidRssLink ||
        error instanceof InvalidYouTubeChannel ||
        error instanceof UnreadableYouTubeChannel ||
        error instanceof InvalidSpotifyShow ||
        error instanceof UnreadableSpotifyShow
    )
}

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
            message: "You have previewed too many feeds. Try again later",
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
            if (!userId)
                return reply.code(401).send({ message: "Sign in required" })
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
                return reply
                    .code(403)
                    .send({ message: "This reader belongs to another account" })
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
            async (request, reply) => {
                const rssLink = await deps.sourceLinks.resolve(
                    request.body.rawRssLink,
                )
                if (
                    !(await deps.subscriptions.find(
                        request.body.userId,
                        rssLink,
                    ))
                )
                    return reply
                        .code(400)
                        .send({ message: "Subscribe before refreshing" })
                await refreshSource(rssLink, deps, "manual")
                const source = await deps.sources.findByLink(rssLink)
                return {
                    ok: true,
                    lastFetchAt: source?.lastFetchAt,
                    refresh: source?.refresh.state,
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
            async (request, reply) => {
                try {
                    const post = await toggleCollection(request.body, deps)
                    return {
                        ok: true,
                        postId: post.postId,
                        favoriteAt: post.favoriteAt,
                        laterAt: post.laterAt,
                    }
                } catch (error) {
                    if (error instanceof MissingUserPost)
                        return reply.code(400).send({ message: error.message })
                    throw error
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
                        400: z.object({
                            message: z.string(),
                        }),
                    },
                },
            },
            async (request, reply) => {
                try {
                    const subscription = await subscribeToSource(
                        request.body,
                        deps,
                    )
                    return { ok: true as const, rssLink: subscription.rssLink }
                } catch (error) {
                    if (
                        error instanceof AlreadySubscribed ||
                        rejectedLink(error) ||
                        error instanceof SourceNotLoaded ||
                        error instanceof MissingUser
                    ) {
                        return reply.code(400).send({ message: error.message })
                    }
                    throw error
                }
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
                        400: z.object({
                            message: z.string(),
                        }),
                        429: z.object({
                            message: z.string(),
                            retryAt: z.string(),
                        }),
                    },
                },
            },
            async (request, reply) => {
                try {
                    const preview = await previewFeed(request.body, deps)
                    return {
                        ok: true as const,
                        rssLink: preview.rssLink,
                        feedTitle: preview.title,
                        kind: preview.kind,
                        lastFetchAt: preview.lastFetchAt?.toISOString(),
                        posts: preview.posts.map(
                            ({ archivedImage, ...post }) => ({
                                ...post,
                                imageUrl: ownImageUrl(
                                    { imageUrl: post.imageUrl, archivedImage },
                                    POST_IMAGE_SIZE,
                                ),
                            }),
                        ),
                    }
                } catch (error) {
                    if (
                        error instanceof InvalidSubscription ||
                        rejectedLink(error)
                    ) {
                        return reply.code(400).send({ message: error.message })
                    }
                    throw error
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
                        400: z.object({
                            message: z.string(),
                        }),
                    },
                },
            },
            async (request, reply) => {
                try {
                    const subscription = await unsubscribeFromSource(
                        {
                            userId: request.query.userId,
                            rawRssLink: request.query.rawRssLink,
                        },
                        deps,
                    )
                    return { ok: true as const, rssLink: subscription.rssLink }
                } catch (error) {
                    if (error instanceof NotSubscribed || rejectedLink(error)) {
                        return reply.code(400).send({ message: error.message })
                    }
                    throw error
                }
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
                        500: z.object({
                            message: z.string(),
                        }),
                    },
                },
            },
            async (request, reply) => {
                try {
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
                            refresh: item.refresh,
                            latestPostAt: item.latestPostAt,
                            subscribedAt: item.subscribedAt,
                            postCount: item.postCount,
                            unreadCount: item.unreadCount,
                            notify: item.notify,
                            notifyEmail: item.notifyEmail,
                        })),
                    }
                } catch (error) {
                    if (error instanceof MissingSource) {
                        request.log.error(
                            {
                                err: error,
                                userId: error.userId,
                                rssLink: error.rssLink,
                            },
                            "subscription has no source",
                        )
                        return reply.code(500).send({ message: error.message })
                    }
                    throw error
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
                        400: z.object({
                            message: z.string(),
                        }),
                        500: z.object({
                            message: z.string(),
                        }),
                    },
                },
            },
            async (request, reply) => {
                try {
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
                } catch (error) {
                    if (rejectedLink(error) || error instanceof NotSubscribed) {
                        return reply.code(400).send({ message: error.message })
                    }
                    if (error instanceof MissingSource) {
                        request.log.error(
                            {
                                err: error,
                                userId: error.userId,
                                rssLink: error.rssLink,
                            },
                            "subscription has no source",
                        )
                        return reply.code(500).send({ message: error.message })
                    }
                    throw error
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
                        400: z.object({
                            message: z.string(),
                        }),
                    },
                },
            },
            async (request, reply) => {
                try {
                    const userPost = await toggleUserPostRead(
                        request.body,
                        deps,
                    )
                    return {
                        ok: true as const,
                        postId: userPost.postId,
                        read: userPost.readState === "read",
                    }
                } catch (error) {
                    if (error instanceof MissingUserPost) {
                        return reply.code(400).send({ message: error.message })
                    }
                    throw error
                }
            },
        )
    }
}
