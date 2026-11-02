import Fastify from 'fastify'
import fastifySwagger from '@fastify/swagger'
import fastifySwaggerUi from '@fastify/swagger-ui'
import {
    jsonSchemaTransform,
    serializerCompiler,
    validatorCompiler,
    type ZodTypeProvider,
} from '@fastify/type-provider-zod'
import { z } from 'zod'
import { feedRoutes } from './api/feed.js'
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

await app.register(feedRoutes({
    sources: new InMemorySourceRepository(),
    subscriptions: new InMemorySubscriptionRepository(),
    posts: new InMemoryPostRepository(),
    userPosts: new InMemoryUserPostRepository(),
    feeds: new RssFeedFetcher(),
}))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
        app.close().then(() => process.exit(0), () => process.exit(1))
    })
}

try {
    await app.listen({ port: 3000, host: '0.0.0.0' })
    console.log('Swagger UI: http://localhost:3000/ui')
} catch (error) {
    app.log.error(error)
    process.exit(1)
}
