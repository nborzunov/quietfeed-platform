import Fastify from 'fastify'
import fastifySwagger from '@fastify/swagger'
import fastifySwaggerUi from '@fastify/swagger-ui'
import {
    jsonSchemaTransform,
    serializerCompiler,
    validatorCompiler,
    type ZodTypeProvider,
} from '@fastify/type-provider-zod'
import closeWithGrace from 'close-with-grace'
import { z } from 'zod'
import { feedRoutes } from './api/feed.js'
import { crawlPlugin } from './infrastructure/crawl/crawlPlugin.js'
import { InMemorySourceRepository } from './infrastructure/sources/inMemorySourceRepository.js'
import { InMemorySubscriptionRepository } from './infrastructure/subscriptions/inMemorySubscriptionRepository.js'
import { InMemoryPostRepository } from './infrastructure/posts/inMemoryPostRepository.js'
import { InMemoryUserPostRepository } from './infrastructure/userPosts/inMemoryUserPostRepository.js'
import { RssFeedFetcher } from './infrastructure/rss/rssFeedFetcher.js'

const app = Fastify({ logger: true })

app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)

await app.register(fastifySwagger, {
    openapi: {
        info: {
            title: 'Media Crawler API',
            version: '0.1.0',
        },
    },
    transform: jsonSchemaTransform,
})

await app.register(fastifySwaggerUi, {
    routePrefix: '/ui',
})

const routes = app.withTypeProvider<ZodTypeProvider>()

routes.get('/health', {
    schema: {
        response: {
            200: z.object({ ok: z.literal(true) }),
        },
    },
}, async () => ({ ok: true as const }))

routes.get('/doc', {
    schema: { hide: true },
}, async () => app.swagger())

const deps = {
    sources: new InMemorySourceRepository(),
    subscriptions: new InMemorySubscriptionRepository(),
    posts: new InMemoryPostRepository(),
    userPosts: new InMemoryUserPostRepository(),
    feeds: new RssFeedFetcher(),
}

await app.register(feedRoutes(deps))
await app.register(crawlPlugin(deps))

closeWithGrace({ delay: 10_000, logger: false }, async ({ signal, err }) => {
    if (err) {
        app.log.error({ err }, 'shutting down because of an error')
    } else {
        app.log.info({ signal }, 'shutting down')
    }
    await app.close()
})

try {
    await app.listen({ port: 3000, host: '0.0.0.0' })
    app.log.info('Swagger UI: http://localhost:3000/ui')
} catch (error) {
    app.log.error({ err: error }, 'failed to start')
    process.exit(1)
}
