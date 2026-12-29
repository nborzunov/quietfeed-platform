import fp from "fastify-plugin"
import envSchema from "env-schema"
import { Type, type Static } from "@sinclair/typebox"
import {
    PlatformsOff,
    UnknownPlatform,
} from "../../domain/sources/platformsOff.js"

const schema = Type.Object({
    PORT: Type.Number({ default: 3000 }),
    HOST: Type.String({ default: "0.0.0.0" }),
    SENTRY_DSN: Type.Optional(Type.String()),
    SENTRY_ENVIRONMENT: Type.Optional(Type.String()),
    SENTRY_RELEASE: Type.Optional(Type.String()),
    METRICS_TOKEN: Type.Optional(Type.String({ minLength: 32 })),
    DATABASE_URL: Type.String({ minLength: 1 }),
    /** redis://, rediss:// or redis+sentinel://host:26379,host2:26379/master */
    REDIS_URL: Type.String({ default: "redis://localhost:6379", minLength: 1 }),
    /** Comma-separated emails allowed to open /admin/queues. */
    ADMIN_EMAILS: Type.Optional(Type.String()),
    CRAWL_EVERY_MS: Type.Number({ default: 60_000, minimum: 1_000 }),
    LOG_LEVEL: Type.Union(
        [
            Type.Literal("trace"),
            Type.Literal("debug"),
            Type.Literal("info"),
            Type.Literal("warn"),
            Type.Literal("error"),
            Type.Literal("fatal"),
        ],
        { default: "info" },
    ),
    SESSION_SECRET: Type.String({ minLength: 32 }),
    WEB_ORIGIN: Type.String({ default: "http://localhost:5173", minLength: 1 }),
    /** Public base URL of the API for links in emails (one-click unsubscribe); defaults to `${WEB_ORIGIN}/api`, which proxies the API. */
    API_PUBLIC_URL: Type.Optional(Type.String({ minLength: 1 })),
    COOKIE_SECURE: Type.Union([Type.Literal("true"), Type.Literal("false")], {
        default: "false",
    }),
    NODE_ENV: Type.Optional(
        Type.Union([
            Type.Literal("development"),
            Type.Literal("test"),
            Type.Literal("production"),
        ]),
    ),
    /** Image archive bucket; archiving is off unless this and IMAGE_PUBLIC_BASE_URL are set. */
    IMAGE_BUCKET: Type.Optional(Type.String({ minLength: 1 })),
    IMAGE_BUCKET_REGION: Type.String({ default: "us-east-1", minLength: 1 }),
    /** S3-compatible endpoint (MinIO, R2); omit for AWS S3. */
    IMAGE_BUCKET_ENDPOINT: Type.Optional(Type.String({ minLength: 1 })),
    IMAGE_BUCKET_ACCESS_KEY_ID: Type.Optional(Type.String()),
    IMAGE_BUCKET_SECRET_ACCESS_KEY: Type.Optional(Type.String()),
    IMAGE_BUCKET_FORCE_PATH_STYLE: Type.Union(
        [Type.Literal("true"), Type.Literal("false")],
        { default: "false" },
    ),
    /** Public URL the bucket's objects are served from (bucket or CDN); https for readers. */
    IMAGE_PUBLIC_BASE_URL: Type.Optional(Type.String({ minLength: 1 })),
    /** YouTube Data API key for loading a channel's older videos; without it channels load only what polling finds. Required in production. */
    YOUTUBE_API_KEY: Type.Optional(Type.String({ minLength: 1 })),
    /** The owner's Spotify app (client credentials flow). With both set, shows are polled through the Web API and load their older episodes; without them, shows are polled from their web page and load nothing older. Required in production. */
    SPOTIFY_CLIENT_ID: Type.Optional(Type.String({ minLength: 1 })),
    SPOTIFY_CLIENT_SECRET: Type.Optional(Type.String({ minLength: 1 })),
    /** Country (ISO 3166-1 alpha-2) the Spotify catalog is read in; an app token needs one. */
    SPOTIFY_MARKET: Type.String({ default: "US", pattern: "^[A-Z]{2}$" }),
    /** Pages of older Posts read per second across all instances. */
    OLDER_POSTS_PAGES_PER_SECOND: Type.Number({
        default: 2,
        exclusiveMinimum: 0,
    }),
    /** The largest file of Subscriptions a reader may import. */
    OPML_IMPORT_MAX_BYTES: Type.Integer({ default: 2_000_000, minimum: 1 }),
    /** The most feeds one such file may hold. */
    OPML_IMPORT_MAX_FEEDS: Type.Integer({ default: 2_000, minimum: 1 }),
    /** Comma-separated platforms that are switched off (`PlatformsOff`). */
    PLATFORMS_OFF: Type.Optional(Type.String()),
    /** Elasticsearch for global search; without it nothing is indexed or searched. */
    ELASTICSEARCH_URL: Type.Optional(Type.String()),
    ELASTICSEARCH_USERNAME: Type.Optional(Type.String()),
    ELASTICSEARCH_PASSWORD: Type.Optional(Type.String()),
    /** Shows global search to readers. Turn it on once the first index is built (`search:rebuild`). */
    SEARCH_ENABLED: Type.Union([Type.Literal("true"), Type.Literal("false")], {
        default: "false",
    }),
    RESEND_API_KEY: Type.Optional(Type.String()),
    /** Dev/test only (ignored in production): writes every email as JSON into this directory. */
    MAIL_SINK_DIR: Type.Optional(Type.String()),
    /** Dev/test only (ignored in production): comma-separated `host:port` feed hosts exempt from the private-address guard. */
    DEV_TRUSTED_FEED_HOSTS: Type.Optional(Type.String()),
    /** How often the delivery reconciler sweeps for stuck emails. */
    DELIVERY_RECONCILE_EVERY_MS: Type.Number({
        default: 180_000,
        minimum: 1_000,
    }),
    /** How long an email stays pending before the reconciler re-enqueues it. */
    DELIVERY_STUCK_AFTER_MS: Type.Number({ default: 120_000, minimum: 1_000 }),
    MAIL_FROM: Type.Optional(Type.String()),
    /** Web Push: the server's key pair (`pnpm --filter api push:keys`) and a contact, `mailto:` or https. Without all three there is no Push channel. */
    VAPID_PUBLIC_KEY: Type.Optional(Type.String()),
    VAPID_PRIVATE_KEY: Type.Optional(Type.String()),
    VAPID_SUBJECT: Type.Optional(Type.String()),
    /** Try-out of YouTube's notifications (#138): with it the API logs what YouTube's hub sends it. Removed with the try-out. */
    YOUTUBE_NOTICE_TRIAL_SECRET: Type.Optional(Type.String({ minLength: 32 })),
    /** Reverse-proxy hops in front of the API whose X-Forwarded-For entries are trusted for the client IP (Fastify `trustProxy`); 0 trusts none, so clients cannot spoof their IP. */
    TRUST_PROXY_HOPS: Type.Integer({ default: 0, minimum: 0 }),
})

export type Config = Static<typeof schema>

export interface ConfigPluginOptions {
    config: Config
}

declare module "fastify" {
    interface FastifyInstance {
        config: Config
    }
}

export function loadConfig(): Config {
    return envSchema<Config>({
        schema,
        dotenv: true,
    })
}

/** A config from the given settings and the defaults only: no environment, no `.env`. */
export function configFrom(settings: Record<string, string>): Config {
    return envSchema<Config>({ schema, data: settings, env: false })
}

/** Without these the app runs but can't do its job: email sign-in codes, or load older Posts. */
const REQUIRED_IN_PRODUCTION = [
    "RESEND_API_KEY",
    "MAIL_FROM",
    "YOUTUBE_API_KEY",
    "SPOTIFY_CLIENT_ID",
    "SPOTIFY_CLIENT_SECRET",
] as const

/** What `SEARCH_ENABLED=true` needs in production. */
const REQUIRED_FOR_SEARCH = [
    "ELASTICSEARCH_URL",
    "ELASTICSEARCH_PASSWORD",
] as const

/** Defaults (and the `.env.example` secret) that only suit development. */
const DEVELOPMENT_VALUES = {
    REDIS_URL: "redis://localhost:6379",
    WEB_ORIGIN: "http://localhost:5173",
    COOKIE_SECURE: "false",
    SESSION_SECRET: "local-dev-only-change-me-before-any-deploy",
} as const

/**
 * Stops a production API that would start but not work: a deploy then fails its
 * health check instead of replacing the running version. The error names every
 * setting at once and never a value.
 */
export function assertProductionSettings(
    config: Pick<
        Config,
        | "NODE_ENV"
        | (typeof REQUIRED_IN_PRODUCTION)[number]
        | keyof typeof DEVELOPMENT_VALUES
        | "SEARCH_ENABLED"
        | (typeof REQUIRED_FOR_SEARCH)[number]
    >,
): void {
    if (config.NODE_ENV !== "production") return
    const missing = [
        ...REQUIRED_IN_PRODUCTION,
        ...(config.SEARCH_ENABLED === "true" ? REQUIRED_FOR_SEARCH : []),
    ].filter((name) => !config[name]?.trim())
    const development = (
        Object.keys(DEVELOPMENT_VALUES) as (keyof typeof DEVELOPMENT_VALUES)[]
    ).filter((name) => config[name] === DEVELOPMENT_VALUES[name])
    const problems = [
        missing.length > 0 && `Required in production: ${missing.join(", ")}`,
        development.length > 0 &&
            `Not set for production (development value): ${development.join(", ")}`,
    ].filter((problem) => problem !== false)
    if (problems.length > 0) throw new Error(problems.join("\n"))
}

export const configPlugin = fp<ConfigPluginOptions>(
    async function configPlugin(fastify, options) {
        fastify.decorate("config", options.config)
    },
    {
        name: "config",
    },
)

/** The platforms switched off by `PLATFORMS_OFF`; an unknown name stops the start. */
export function platformsOff(
    config: Pick<Config, "PLATFORMS_OFF">,
): PlatformsOff {
    try {
        return PlatformsOff.from(config.PLATFORMS_OFF)
    } catch (error) {
        if (!(error instanceof UnknownPlatform)) throw error
        throw new Error(`PLATFORMS_OFF: ${error.message}`, { cause: error })
    }
}

/**
 * Feed hosts exempt from the SSRF guard, for local fixture feeds in development and
 * the end-to-end suite. Always empty in production, whatever the environment says.
 */
export function trustedFeedHosts(
    config: Pick<Config, "NODE_ENV" | "DEV_TRUSTED_FEED_HOSTS">,
): ReadonlySet<string> {
    if (config.NODE_ENV === "production") return new Set()
    return new Set(
        (config.DEV_TRUSTED_FEED_HOSTS ?? "")
            .split(",")
            .map((host) => host.trim().toLowerCase())
            .filter((host) => host.length > 0),
    )
}
