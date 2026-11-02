import { z } from 'zod'
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod'
import { subscribeToSource, AlreadySubscribed, InvalidRssLink } from '../application/subscriptions/subscribeToSource.js'
import { unsubscribeFromSource } from '../application/subscriptions/unsubscribeFromSource.js'
import { getTimeline } from '../application/timeline/getTimeline.js'
import { getFeed } from '../application/feeds/getFeed.js'
import { toggleUserPostRead } from '../application/userPosts/toggleUserPostRead.js'
import { InvalidRawRssLink, MissingSource } from '../domain/sources/source.js'
import { NotSubscribed } from '../domain/subscriptions/subscription.js'
import { MissingUserPost } from '../domain/userPosts/userPost.js'
import type { SourceRepository } from '../domain/sources/sourceRepository.js'
import type { SubscriptionRepository } from '../domain/subscriptions/subscriptionRepository.js'
import type { PostRepository } from '../domain/posts/postRepository.js'
import type { UserPostRepository } from '../domain/userPosts/userPostRepository.js'
import type { FeedFetcher } from '../application/feeds/feedFetcher.js'

export type FeedDeps = {
    sources: SourceRepository
    subscriptions: SubscriptionRepository
    posts: PostRepository
    userPosts: UserPostRepository
    feeds: FeedFetcher
}

export function feedRoutes(deps: FeedDeps): FastifyPluginAsyncZod {
    return async (app) => {
        app.post('/feed', {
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
        }, async (request, reply) => {
            try {
                const subscription = await subscribeToSource(request.body, deps)
                return { ok: true as const, rssLink: subscription.rssLink }
            } catch (error) {
                if (error instanceof AlreadySubscribed || error instanceof InvalidRssLink || error instanceof InvalidRawRssLink) {
                    return reply.code(400).send({ message: error.message })
                }
                throw error
            }
        })

        app.delete('/feed', {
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
        }, async (request, reply) => {
            try {
                const subscription = await unsubscribeFromSource({
                    userId: request.query.userId,
                    rawRssLink: request.query.rawRssLink,
                }, deps)
                return { ok: true as const, rssLink: subscription.rssLink }
            } catch (error) {
                if (error instanceof NotSubscribed || error instanceof InvalidRawRssLink) {
                    return reply.code(400).send({ message: error.message })
                }
                throw error
            }
        })

        app.get('/feed', {
            schema: {
                querystring: z.object({
                    userId: z.string(),
                }),
                response: {
                    200: z.object({
                        ok: z.literal(true),
                        feeds: z.array(z.object({
                            rssLink: z.string(),
                            feedTitle: z.string().optional(),
                            lastFetchAt: z.string().optional(),
                            postCount: z.number(),
                        })),
                    }),
                    500: z.object({
                        message: z.string(),
                    }),
                },
            },
        }, async (request, reply) => {
            try {
                const feeds = await getTimeline({ userId: request.query.userId }, deps)
                return {
                    ok: true as const,
                    feeds: feeds.map((item) => ({
                        rssLink: item.rssLink,
                        feedTitle: item.title,
                        lastFetchAt: item.lastFetchAt?.toISOString(),
                        postCount: item.postCount,
                    })),
                }
            } catch (error) {
                if (error instanceof MissingSource) {
                    request.log.error({ err: error, userId: error.userId, rssLink: error.rssLink }, 'subscription has no source')
                    return reply.code(500).send({ message: error.message })
                }
                throw error
            }
        })

        app.get('/feed/items', {
            schema: {
                querystring: z.object({
                    userId: z.string(),
                    rawRssLink: z.string(),
                }),
                response: {
                    200: z.object({
                        ok: z.literal(true),
                        userPosts: z.array(z.object({
                            postId: z.string(),
                            rssLink: z.string(),
                            title: z.string().optional(),
                            read: z.boolean(),
                        })),
                    }),
                    400: z.object({
                        message: z.string(),
                    }),
                    500: z.object({
                        message: z.string(),
                    }),
                },
            },
        }, async (request, reply) => {
            try {
                const userPosts = await getFeed({
                    userId: request.query.userId,
                    rawRssLink: request.query.rawRssLink,
                }, deps)
                return {
                    ok: true as const,
                    userPosts: userPosts.map((item) => ({
                        postId: item.postId,
                        rssLink: item.rssLink,
                        title: item.title,
                        read: item.read,
                    })),
                }
            } catch (error) {
                if (error instanceof InvalidRawRssLink || error instanceof NotSubscribed) {
                    return reply.code(400).send({ message: error.message })
                }
                if (error instanceof MissingSource) {
                    request.log.error({ err: error, userId: error.userId, rssLink: error.rssLink }, 'subscription has no source')
                    return reply.code(500).send({ message: error.message })
                }
                throw error
            }
        })

        app.post('/feed/items/read', {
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
        }, async (request, reply) => {
            try {
                const userPost = await toggleUserPostRead(request.body, deps)
                return {
                    ok: true as const,
                    postId: userPost.postId,
                    read: userPost.readState === 'read',
                }
            } catch (error) {
                if (error instanceof MissingUserPost) {
                    return reply.code(400).send({ message: error.message })
                }
                throw error
            }
        })
    }
}
