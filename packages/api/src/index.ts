import { readSession } from "./application/auth/readSession.js"
import Fastify from "fastify"
import cookie from "@fastify/cookie"
import cors from "@fastify/cors"
import fastifySwagger from "@fastify/swagger"
import fastifySwaggerUi from "@fastify/swagger-ui"
import {
    jsonSchemaTransform,
    serializerCompiler,
    validatorCompiler,
    type ZodTypeProvider,
} from "@fastify/type-provider-zod"
import closeWithGrace from "close-with-grace"
import { z } from "zod"
import { authRoutes } from "./api/auth.js"
import { accountRoutes } from "./api/account.js"
import { feedRoutes } from "./api/feed.js"
import { createMailer } from "./infrastructure/mail/mailer.js"
import { crawlPlugin } from "./infrastructure/crawl/crawlPlugin.js"
import {
    configPlugin,
    loadConfig,
} from "./infrastructure/config/configPlugin.js"
import { databasePlugin } from "./infrastructure/db/databasePlugin.js"
import { repositoriesPlugin } from "./infrastructure/db/repositoriesPlugin.js"
import { RssFeedFetcher } from "./infrastructure/rss/rssFeedFetcher.js"

const config = loadConfig()

const app = Fastify({
    logger: {
        level: config.LOG_LEVEL,
        redact: ["req.headers.authorization", "req.headers.cookie"],
    },
})

app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)

await app.register(configPlugin, { config })
await app.register(databasePlugin)
await app.register(repositoriesPlugin)

await app.register(fastifySwagger, {
    openapi: {
        info: {
            title: "Media Crawler API",
            version: "0.1.0",
        },
    },
    transform: jsonSchemaTransform,
})

await app.register(fastifySwaggerUi, {
    routePrefix: "/ui",
})

const routes = app.withTypeProvider<ZodTypeProvider>()

routes.get(
    "/health",
    {
        schema: {
            response: {
                200: z.object({ ok: z.literal(true) }),
            },
        },
    },
    async () => ({ ok: true as const }),
)

routes.get(
    "/health/ready",
    {
        schema: {
            response: {
                200: z.object({ ok: z.literal(true) }),
                503: z.object({ ok: z.literal(false) }),
            },
        },
    },
    async (_request, reply) => {
        const ready = await app.checkDatabaseHealth()
        if (!ready) return reply.code(503).send({ ok: false as const })
        return { ok: true as const }
    },
)

routes.get(
    "/doc",
    {
        schema: { hide: true },
    },
    async () => app.swagger(),
)

const sourceReader = new RssFeedFetcher()

const deps = {
    sources: app.repositories.sources,
    subscriptions: app.repositories.subscriptions,
    posts: app.repositories.posts,
    userPosts: app.repositories.userPosts,
    users: app.repositories.users,
    feeds: sourceReader,
    sourceLinks: sourceReader,
    transaction: app.transaction,
}

await app.register(cookie)
await app.register(cors, {
    origin: config.WEB_ORIGIN,
    credentials: true,
})
const mailer = createMailer(config, {
    info: (message) => app.log.info(message),
})
const auth = {
    users: app.repositories.users,
    signInCodes: app.repositories.signInCodes,
    sessions: app.repositories.sessions,
    mailer,
    sessionSecret: config.SESSION_SECRET,
    now: () => new Date(),
    transaction: app.transaction,
}
await app.register(
    authRoutes({
        auth,
        secureCookie: config.COOKIE_SECURE === "true",
    }),
)
await app.register(
    feedRoutes(deps, async (token) => (await readSession(token, auth))?.id),
)
await app.register(
    accountRoutes({
        deps: {
            subscriptions: app.repositories.subscriptions,
            sources: app.repositories.sources,
            accountData: app.repositories.accountData,
            mailer,
            transaction: app.transaction,
            now: () => new Date(),
        },
        sessionUser: (token) => readSession(token, auth),
        secureCookie: config.COOKIE_SECURE === "true",
    }),
)
await app.register(crawlPlugin(deps))

closeWithGrace({ delay: 10_000, logger: false }, async ({ signal, err }) => {
    if (err) {
        app.log.error({ err }, "shutting down because of an error")
    } else {
        app.log.info({ signal }, "shutting down")
    }
    await app.close()
})

try {
    await app.listen({ port: config.PORT, host: config.HOST })
    app.log.info(`Swagger UI: http://localhost:${config.PORT}/ui`)
} catch (error) {
    app.log.error({ err: error }, "failed to start")
    process.exit(1)
}
