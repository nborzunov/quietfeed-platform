import { crawlerUserAgent } from "./infrastructure/http/crawlerUserAgent.js"
import {
    readSession,
    readSessionUserId,
} from "./application/auth/readSession.js"
import { readerActive } from "./application/accounts/readerActive.js"
import Fastify, { type FastifyInstance } from "fastify"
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
import { z } from "zod"
import { authRoutes, SESSION_COOKIE } from "./api/auth.js"
import { domainFailure, registerErrorHandling } from "./api/errors.js"
import { accountRoutes } from "./api/account.js"
import { eventRoutes, subscriptionChangeHook } from "./api/events.js"
import { RealtimeHub } from "./application/realtime/realtimeHub.js"
import { importRoutes } from "./api/imports.js"
import {
    bullmqImportQueue,
    registerImportJobs,
} from "./infrastructure/imports/importJobs.js"
import { readImportFile } from "./infrastructure/imports/readImportFile.js"
import {
    bullmqArticleQueue,
    registerArticleJobs,
} from "./infrastructure/articles/articleJobs.js"
import {
    articlePages,
    MAX_PAGE_BYTES,
} from "./infrastructure/articles/articlePages.js"
import { sitePace } from "./infrastructure/imports/sitePace.js"
import { feedRoutes } from "./api/feed.js"
import { unsubscribeRoutes } from "./api/unsubscribe.js"
import { youtubeNoticeRoutes } from "./api/youtubeNotices.js"
import { unsubscribeTokens } from "./application/notifications/unsubscribeTokens.js"
import { deliveryPlugin } from "./infrastructure/delivery/deliveryPlugin.js"
import { emailTemplates } from "./infrastructure/mail/templates/index.js"
import { searchRoutes } from "./api/search.js"
import { settingsRoutes } from "./api/settings.js"
import { shortcutRoutes } from "./api/shortcuts.js"
import { topicRoutes } from "./api/topics.js"
import { notificationRoutes } from "./api/notifications.js"
import { pushRoutes } from "./api/push.js"
import { newPostsHook } from "./application/notifications/newPostNotifications.js"
import { digestRoutes } from "./api/digests.js"
import {
    type EmptyDigestPeriods,
    runDigestTick,
} from "./application/digests/generateDigests.js"
import { publicFetch } from "./infrastructure/http/publicFetch.js"
import { pushMessages } from "./infrastructure/push/pushMessages.js"
import { vapidKeys } from "./infrastructure/push/vapidKeys.js"
import { webPushSender } from "./infrastructure/push/webPushSender.js"
import { createMailer, type AppMailer } from "./infrastructure/mail/mailer.js"
import { deliveryPolicy } from "./domain/notifications/emailDelivery.js"
import { DEFAULT_ATTEMPTS } from "./infrastructure/queue/jobs.js"
import { parseAdminEmails } from "./infrastructure/admin/adminAccess.js"
import { bullBoardPlugin } from "./infrastructure/admin/bullBoardPlugin.js"
import { registerMetrics } from "./infrastructure/admin/metrics.js"
import type { ErrorTracking } from "./infrastructure/observability/errorTracking.js"
import { onlyIfChanged } from "./infrastructure/http/onlyIfChanged.js"
import { crawlPlugin } from "./infrastructure/crawl/crawlPlugin.js"
import { eventsPlugin } from "./infrastructure/events/eventsPlugin.js"
import { registerNoticeJobs } from "./infrastructure/crawl/noticeJobs.js"
import { registerPlatformWatch } from "./infrastructure/crawl/platformWatch.js"
import { registerDigestTick } from "./infrastructure/queue/digestTick.js"
import { queuePlugin } from "./infrastructure/queue/queuePlugin.js"
import {
    imagesPlugin,
    type ImageHosts,
} from "./infrastructure/images/imagesPlugin.js"
import { redisRateLimit } from "./infrastructure/redis/rateLimitStore.js"
import { redisPlugin } from "./infrastructure/redis/redisPlugin.js"
import {
    configPlugin,
    platformsOff,
    trustedFeedHosts,
    type Config,
} from "./infrastructure/config/configPlugin.js"
import { databasePlugin } from "./infrastructure/db/databasePlugin.js"
import { repositoriesPlugin } from "./infrastructure/db/repositoriesPlugin.js"
import { storedSourceLinks } from "./application/sources/storedSourceLinks.js"
import { RssFeedFetcher } from "./infrastructure/rss/rssFeedFetcher.js"
import { createSourceFetch } from "./infrastructure/rss/sourceTransport.js"
import {
    noPostIndex,
    postIndexFromConfig,
} from "./infrastructure/search/searchConfig.js"
import { youtubeLengths } from "./infrastructure/youtube/youtubeLengths.js"
import {
    publicApiUrl,
    YouTubeNoticeHub,
} from "./infrastructure/youtube/youtubeNoticeHub.js"
import { youtubeShorts } from "./infrastructure/youtube/youtubeShorts.js"
import { muteRuleRoutes } from "./api/muteRules.js"
import { registerSearchJobs } from "./infrastructure/search/searchJobs.js"
import { olderPostsHook } from "./application/sources/olderPosts.js"
import { olderPostsReaders } from "./infrastructure/history/olderPostsReaders.js"
import { spotifyApiFromConfig } from "./infrastructure/spotify/spotifyConfig.js"
import {
    bullmqOlderPostsQueue,
    registerHistoryJobs,
} from "./infrastructure/history/historyJobs.js"

/** What the app reaches outside PostgreSQL and Redis. */
export interface OutsideWorld {
    /** HTTP to the providers (feeds, blogs, YouTube and Spotify) and to push services. */
    fetch: typeof fetch
    images: ImageHosts
    mailer: AppMailer
}

export interface BuildAppOptions {
    /** Undefined when errors are not reported anywhere. */
    tracking: ErrorTracking
    /** Gets the app before it connects to anything, so a failed start can close it. */
    onCreate(app: FastifyInstance): void
    /** Stand-ins for tests; whatever is left out is the real thing. */
    outside?: Partial<OutsideWorld>
}

/**
 * The whole API, connected as readers get it: `index.ts` runs it and tests
 * start the same one. It does not listen, and its job workers start with
 * `app.ready()` (which `listen()` and `inject()` call).
 */
export async function buildApp(
    config: Config,
    { tracking, onCreate, outside = {} }: BuildAppOptions,
): Promise<FastifyInstance> {
    // First, so that a wrong name stops the start before anything connects.
    const off = platformsOff(config)
    const app = Fastify({
        // Trust only the configured number of proxy hops for X-Forwarded-For (see TRUST_PROXY_HOPS).
        trustProxy: (_address, hop) => hop < config.TRUST_PROXY_HOPS,
        logger: {
            level: config.LOG_LEVEL,
            redact: ["req.headers.authorization", "req.headers.cookie"],
        },
    })

    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    // One `failure {error}` shape for every error and unknown route; 5xx are logged with the request id.
    registerErrorHandling(app)
    tracking?.registerRequests(app)
    onCreate(app)

    await app.register(configPlugin, { config })
    await app.register(databasePlugin)
    await app.register(repositoriesPlugin)
    await app.register(redisPlugin, { url: config.REDIS_URL })
    await app.register(eventsPlugin)
    await app.register(queuePlugin, {
        onFailure:
            tracking &&
            ((error, job, deadLettered) => {
                tracking.capture(
                    error,
                    deadLettered ? "job_dead_lettered" : "job_attempt_failed",
                    { job },
                )
            }),
    })
    await app.register(imagesPlugin, { hosts: outside.images })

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

    // PostgreSQL is required. Without Redis, reading still works, so the
    // instance stays in rotation and reports itself degraded.
    routes.get(
        "/health/ready",
        {
            schema: {
                response: {
                    200: z.object({
                        ok: z.literal(true),
                        status: z.enum(["ready", "degraded"]),
                        redis: z.enum(["up", "down"]),
                    }),
                    503: z.object({ ok: z.literal(false) }),
                },
            },
        },
        async (_request, reply) => {
            const [database, redis] = await Promise.all([
                app.checkDatabaseHealth(),
                app.redis.checkRedisHealth(),
            ])
            if (!database) return reply.code(503).send({ ok: false as const })
            return {
                ok: true as const,
                status: redis ? ("ready" as const) : ("degraded" as const),
                redis: redis ? ("up" as const) : ("down" as const),
            }
        },
    )

    registerMetrics(app, config.METRICS_TOKEN)

    routes.get(
        "/doc",
        {
            schema: { hide: true },
        },
        async () => app.swagger(),
    )

    const trustedHosts = trustedFeedHosts(config)
    if (trustedHosts.size > 0)
        app.log.warn(
            { hosts: [...trustedHosts] },
            "DEV_TRUSTED_FEED_HOSTS: these feed hosts bypass the private-address guard (never in production)",
        )
    if (off.names.length > 0)
        app.log.warn(
            { platforms: off.names },
            "PLATFORMS_OFF: these platforms are switched off",
        )
    const spotify = spotifyApiFromConfig(
        config,
        app.log,
        onlyIfChanged(outside.fetch),
    )
    const sourceReader = RssFeedFetcher.guarded(
        trustedHosts,
        crawlerUserAgent(config.WEB_ORIGIN),
        spotify,
        outside.fetch,
        off,
    )

    const fetchSource = createSourceFetch({
        fetchPage: outside.fetch,
        trustedHosts,
        userAgent: crawlerUserAgent(config.WEB_ORIGIN),
    })

    const policy = deliveryPolicy({
        maxAttempts: DEFAULT_ATTEMPTS,
        stuckAfterMs: config.DELIVERY_STUCK_AFTER_MS,
    })
    const mailer =
        outside.mailer ??
        createMailer(
            config,
            { info: (message) => app.log.info(message) },
            {
                sendTimeoutMs: policy.sendTimeoutMs,
                onDirectDeliveryFailed:
                    tracking &&
                    ((error) =>
                        tracking.capture(error, "email_delivery_failed")),
            },
        )
    const vapid = vapidKeys(config)
    // Before the feed and crawl deps, which create notifications through `app.notify`.
    await app.register(
        deliveryPlugin({
            mailer,
            templates: emailTemplates({
                ...app.repositories,
                archivedImages: app.images.archived,
            }),
            webOrigin: config.WEB_ORIGIN,
            apiOrigin: config.API_PUBLIC_URL,
            sessionSecret: config.SESSION_SECRET,
            reconcileEveryMs: config.DELIVERY_RECONCILE_EVERY_MS,
            stuckAfterMs: config.DELIVERY_STUCK_AFTER_MS,
            policy,
            push: vapid && {
                messages: pushMessages(app.repositories),
                sender: webPushSender({
                    keys: vapid,
                    fetch: outside.fetch ?? publicFetch(),
                    log: app.log.child({ component: "push" }),
                }),
            },
            onDeliveryFailed:
                tracking &&
                (() => {
                    tracking.capture(
                        new Error("Email delivery failed"),
                        "email_delivery_failed",
                    )
                }),
        }),
    )

    const videoLengths = youtubeLengths({
        apiKey: config.YOUTUBE_API_KEY,
        fetchApi: outside.fetch,
        log: app.log.child({ component: "youtube-lengths" }),
    })
    const historyLog = app.log.child({ component: "older-posts" })
    const olderPosts = {
        histories: app.repositories.sourceHistories,
        sources: app.repositories.sources,
        videoLengths,
        siteWaits: app.repositories.siteWaits,
        platformsOff: off,
        posts: app.repositories.posts,
        readers: olderPostsReaders({
            youtubeApiKey: config.YOUTUBE_API_KEY,
            spotify,
            fetchApi: outside.fetch,
            fetchSource,
            log: historyLog,
        }),
        queue: bullmqOlderPostsQueue(app.jobs),
        transaction: app.transaction,
        images: app.images.requests,
        events: app.events,
        log: historyLog,
        now: () => new Date(),
    }

    const deps = {
        sources: app.repositories.sources,
        noticeLeases: app.repositories.noticeLeases,
        siteWaits: app.repositories.siteWaits,
        platformsOff: off,
        platformHealth: app.repositories.platformHealth,
        subscriptions: app.repositories.subscriptions,
        posts: app.repositories.posts,
        userPosts: app.repositories.userPosts,
        users: app.repositories.users,
        topics: app.repositories.topics,
        muteRules: app.repositories.muteRules,
        shorts: youtubeShorts(fetchSource),
        videoLengths,
        feeds: sourceReader,
        sourceLinks: sourceReader,
        feedPages: sourceReader,
        followedLinks: storedSourceLinks(
            app.repositories.sources,
            sourceReader,
            trustedHosts,
        ),
        transaction: app.transaction,
        images: app.images.requests,
        archivedImages: app.images.archived,
        newPosts: newPostsHook({
            notify: app.notify,
            userPosts: app.repositories.userPosts,
            events: app.events,
            log: app.log.child({ component: "new-posts" }),
        }),
        articleQueue: bullmqArticleQueue(app.jobs),
        olderPosts: olderPostsHook({
            ...olderPosts,
            subscriptions: app.repositories.subscriptions,
        }),
        sourceHistories: app.repositories.sourceHistories,
        notifications: app.repositories.notifications,
        digests: app.repositories.digests,
        events: app.events,
        log: app.log.child({ component: "live-events" }),
        now: () => new Date(),
    }

    /** One site is asked for its pages and imported feeds a second apart. */
    const takeTurn = sitePace(1_000)
    const importLog = app.log.child({ component: "imports" })
    const importDeps = {
        ...deps,
        importRuns: app.repositories.importRuns,
        importQueue: bullmqImportQueue(app.jobs),
        importLimits: {
            maxBytes: config.OPML_IMPORT_MAX_BYTES,
            maxFeeds: config.OPML_IMPORT_MAX_FEEDS,
        },
        readImportFile,
        takeTurn,
        errorCode: (error: unknown) => domainFailure(error)?.body.error,
        log: importLog,
    }

    const postIndex = postIndexFromConfig(config)
    if (config.SEARCH_ENABLED === "true" && !postIndex)
        app.log.warn(
            "SEARCH_ENABLED needs ELASTICSEARCH_URL: global search stays hidden",
        )

    await app.register(cookie)
    // Before the feed routes, so the hook covers their subscribe/unsubscribe routes.
    const realtime = new RealtimeHub({
        events: app.events,
        subscriptions: app.repositories.subscriptions,
        available: () => app.redis.checkRedisHealth(),
        log: app.log.child({ component: "realtime" }),
    })
    app.addHook(
        "onResponse",
        subscriptionChangeHook((userId) => realtime.invalidate(userId)),
    )
    await app.register(cors, {
        origin: config.WEB_ORIGIN,
        credentials: true,
    })
    const auth = {
        users: app.repositories.users,
        signInCodes: app.repositories.signInCodes,
        sessions: app.repositories.sessions,
        pushDevices: app.repositories.pushDevices,
        mailer,
        sessionSecret: config.SESSION_SECRET,
        now: () => new Date(),
        transaction: app.transaction,
    }
    const sessionUserId = (token: string | undefined) =>
        readSessionUserId(token, auth)
    await app.register(
        authRoutes({
            auth,
            readerActive: (userId) =>
                readerActive(userId, new Date(), app.repositories),
            secureCookie: config.COOKIE_SECURE === "true",
            search: {
                enabled: config.SEARCH_ENABLED === "true" && Boolean(postIndex),
                settings: app.repositories.searchSettings,
            },
            rateLimit: redisRateLimit(app.redis.command, {
                nameSpace: "media-crawler:rate-limit:auth:",
                failClosed: true,
            }),
        }),
    )
    await app.register(feedRoutes(deps, sessionUserId))
    await app.register(
        accountRoutes({
            deps: {
                subscriptions: app.repositories.subscriptions,
                sources: app.repositories.sources,
                topics: app.repositories.topics,
                accountData: app.repositories.accountData,
                mailer,
                transaction: app.transaction,
                now: () => new Date(),
            },
            sessionUser: (token) => readSession(token, auth),
            secureCookie: config.COOKIE_SECURE === "true",
            rateLimit: redisRateLimit(app.redis.command, {
                nameSpace: "media-crawler:rate-limit:account:",
                failClosed: false,
            }),
        }),
    )
    await app.register(
        eventRoutes({
            hub: realtime,
            sessionUserId,
        }),
    )
    await app.register(
        unsubscribeRoutes({
            tokens: unsubscribeTokens(config.SESSION_SECRET),
            subscriptions: app.repositories.subscriptions,
            notificationSettings: app.repositories.notificationSettings,
            sources: app.repositories.sources,
            transaction: app.transaction,
        }),
    )
    const noticesUrl = publicApiUrl(
        config.API_PUBLIC_URL ?? `${config.WEB_ORIGIN}/api`,
    )
    if (noticesUrl) {
        const notices = {
            noticeLeases: app.repositories.noticeLeases,
            sources: app.repositories.sources,
            platformsOff: off,
            hub: new YouTubeNoticeHub(
                noticesUrl,
                outside.fetch ?? publicFetch(),
            ),
            log: app.log.child({ component: "notices" }),
        }
        await app.register(youtubeNoticeRoutes(notices))
        registerNoticeJobs(app.jobs, notices)
    }
    await app.register(
        notificationRoutes({
            deps,
            sessionUserId,
        }),
    )
    await app.register(
        pushRoutes({
            deps: {
                pushDevices: app.repositories.pushDevices,
                now: () => new Date(),
            },
            publicKey: vapid?.publicKey ?? null,
            sessionUserId,
        }),
    )
    await app.register(
        settingsRoutes({
            pushAvailable: vapid !== undefined,
            deps: {
                settings: app.repositories.notificationSettings,
                subscriptions: app.repositories.subscriptions,
                sources: app.repositories.sources,
                searchSettings: app.repositories.searchSettings,
            },
            sessionUserId,
        }),
    )
    await app.register(
        searchRoutes({
            deps: {
                index: postIndex ?? noPostIndex,
                userPosts: app.repositories.userPosts,
                searchSettings: app.repositories.searchSettings,
                archivedImages: app.images.archived,
            },
            sessionUserId,
            rateLimit: redisRateLimit(app.redis.command, {
                nameSpace: "media-crawler:rate-limit:search:",
                failClosed: false,
            }),
        }),
    )
    await app.register(
        shortcutRoutes({
            deps: { shortcuts: app.repositories.shortcuts },
            sessionUserId,
        }),
    )
    await app.register(
        topicRoutes({
            deps: {
                topics: app.repositories.topics,
                transaction: app.transaction,
            },
            sessionUserId,
        }),
    )
    await app.register(muteRuleRoutes({ deps, sessionUserId }))
    await app.register(
        importRoutes({
            deps: importDeps,
            sessionUserId,
            rateLimit: redisRateLimit(app.redis.command, {
                nameSpace: "media-crawler:rate-limit:import:",
                failClosed: false,
            }),
        }),
    )
    registerImportJobs(app.jobs, importDeps, { log: importLog })
    registerArticleJobs(app.jobs, {
        ...deps,
        readArticle: articlePages(
            createSourceFetch({
                fetchPage:
                    outside.fetch ??
                    publicFetch({ trustedHosts, maxBytes: MAX_PAGE_BYTES }),
                trustedHosts,
                userAgent: crawlerUserAgent(config.WEB_ORIGIN),
            }),
        ),
        takeTurn,
    })
    await app.register(
        digestRoutes({
            deps: {
                ...app.repositories,
                archivedImages: app.images.archived,
            },
            sessionUserId,
        }),
    )
    await app.register(crawlPlugin(deps, { everyMs: config.CRAWL_EVERY_MS }))
    registerPlatformWatch(app.jobs, app.repositories.platformHealth, off, {
        log: app.log.child({ component: "platforms" }),
        report:
            tracking &&
            ((platform) =>
                tracking.capture(
                    new Error("Platform failing"),
                    "platform_failing",
                    { platform },
                )),
    })
    registerHistoryJobs(app.jobs, olderPosts, {
        log: historyLog,
        pagesPerSecond: config.OLDER_POSTS_PAGES_PER_SECOND,
    })
    registerSearchJobs(
        app.jobs,
        postIndex && {
            changes: app.repositories.searchChanges,
            posts: app.repositories.posts,
            copies: postIndex,
        },
        {
            log: app.log.child({ component: "search" }),
            report:
                tracking &&
                ((problem) =>
                    tracking.capture(new Error("Search problem"), problem)),
        },
    )
    const digestLog = app.log.child({ component: "digests" })
    const emptyDigestPeriods: EmptyDigestPeriods = new Map()
    registerDigestTick(app.jobs, () =>
        runDigestTick({
            notificationSettings: app.repositories.notificationSettings,
            digests: app.repositories.digests,
            posts: app.repositories.posts,
            transaction: app.transaction,
            notify: app.notify,
            log: digestLog,
            now: () => new Date(),
            emptyPeriods: emptyDigestPeriods,
        }),
    )
    await app.register(
        bullBoardPlugin({
            queues: app.jobs.queues,
            admins: parseAdminEmails(config.ADMIN_EMAILS),
            signedInEmail: async (request) =>
                (await readSession(request.cookies[SESSION_COOKIE], auth))
                    ?.email,
        }),
    )

    return app
}
