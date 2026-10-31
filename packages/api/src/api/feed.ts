// packages/api/src/api/feed.js
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
// import { subscribeToSource, AlreadySubscribed, InvalidRssLink } from '../application/subscriptions/subscribeToSource.js'
import { getTimeline } from '../application/timeline/getTimeline.js'
import { getFeed } from '../application/feeds/getFeed.js'
import type { SourceRepository } from '../domain/sources/sourceRepository.js'
import type { SubscriptionRepository } from '../domain/subscriptions/subscriptionRepository.js'
import type { PostRepository } from '../domain/posts/postRepository.js'
import { OpenAPIHono, z } from '@hono/zod-openapi'
import { validator } from 'hono-openapi'
// import type { UserPostRepository } from '../domain/userPosts/userPostRepository.js'
// import type { FeedFetcher } from '../application/feeds/feedFetcher.js'

export type FeedDeps = {
    sources: SourceRepository
    subscriptions: SubscriptionRepository
    posts: PostRepository
    // userPosts: UserPostRepository
    // feeds: FeedFetcher
}

export function feedRoutes(deps: FeedDeps) {
    const routes = new OpenAPIHono()

    routes.post('/feed', async (c) => {
        // const body = await c.req.json<{ userId?: string; rssLink?: string }>()
        // if (!body.userId) {
        //     throw new HTTPException(400, { message: 'userId parameter is empty or not passed' })
        // }
        // if (!body.rssLink) {
        //     throw new HTTPException(400, { message: 'RssLink parameter is empty or not passed' })
        // }

        // try {
        //     const subscription = await subscribeToSource(
        //         { userId: body.userId, rssLink: body.rssLink },
        //         deps,
        //     )
        //     return c.json({ ok: true, rssLink: subscription.rssLink })
        // } catch (error) {
        //     if (error instanceof AlreadySubscribed || error instanceof InvalidRssLink) {
        //         throw new HTTPException(400, { message: error.message })
        //     }
        //     throw error
        // }
        c.json({ ok: true })
    })

    routes.get('/feed', validator('query', z.object({ userId: z.string() })), async (c) => {
        const userId = c.req.query('userId')
        if (!userId) {
            throw new HTTPException(400, { message: 'userId parameter is empty or not passed' })
        }

        const feeds = await getTimeline({ userId }, deps)
        return c.json({
            ok: true,
            feeds: feeds.map((item) => ({
                rssLink: item.rssLink,
                feedTitle: item.title,
                lastFetchAt: item.lastFetchAt?.toISOString(),
                postCount: item.postCount,
            })),
        })
    })

    routes.get('/feed/items', async (c) => {
        // const userId = c.req.query('userId')
        // const rssLink = c.req.query('rssLink')
        // if (!userId) {
        //     throw new HTTPException(400, { message: 'userId parameter is empty or not passed' })
        // }
        // if (!rssLink) {
        //     throw new HTTPException(400, { message: 'RssLink parameter is empty or not passed' })
        // }

        // const userPosts = await getFeed({ userId, rssLink }, deps)
        // return c.json({
        //     ok: true,
        //     userPosts: userPosts.map((item) => ({
        //         postId: item.postId,
        //         rssLink: item.rssLink,
        //         title: item.title,
        //         read: item.read,
        //     })),
        // })
        c.json({ ok: true })
    })

    return routes
}