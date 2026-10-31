import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { feedRoutes } from './api/feed.js'
import { InMemorySourceRepository } from './infrastructure/sources/inMemorySourceRepository.js'
import { InMemorySubscriptionRepository } from './infrastructure/subscriptions/inMemorySubscriptionRepository.js'
import { InMemoryPostRepository } from './infrastructure/posts/inMemoryPostRepository.js'
// import { InMemoryUserPostRepository } from './infrastructure/userPosts/inMemoryUserPostRepository.js'
// import { RssFeedFetcher } from './infrastructure/rss/rssFeedFetcher.js'
import { swaggerUI } from '@hono/swagger-ui'
import { openAPIRouteHandler } from 'hono-openapi'

const app = new Hono()

app.get('/health', (c) => c.json({ ok: true }))



app.route('/', feedRoutes({
    sources: new InMemorySourceRepository(),
    subscriptions: new InMemorySubscriptionRepository(),
    posts: new InMemoryPostRepository(),
    // userPosts: new InMemoryUserPostRepository(),
    // feeds: new RssFeedFetcher(),
}))

app.get('/doc', openAPIRouteHandler(app, {
  documentation: {
    info: { title: 'Media Crawler API', version: '0.1.0' },
  },
  includeEmptyPaths: true,
  exclude: ['/doc', '/ui'],
}))
app.get('/ui', swaggerUI({ url: '/doc' }))


serve({ fetch: app.fetch, port: 3000 }, (info) => {
    console.log(`Server is running on http://localhost:${info.port}`)
    console.log(`Swagger UI: http://localhost:${info.port}/ui`)

})