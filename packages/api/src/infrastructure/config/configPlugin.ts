import fp from "fastify-plugin"
import envSchema from "env-schema"
import { Type, type Static } from "@sinclair/typebox"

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
    /** YouTube Data API key for loading a channel's older videos; without it channels load only what polling finds. */
    YOUTUBE_API_KEY: Type.Optional(Type.String({ minLength: 1 })),
    /** The owner's Spotify app (client credentials flow). With both set, shows are polled through the Web API and load their older episodes; without them, shows are polled from their web page and load nothing older. */
    SPOTIFY_CLIENT_ID: Type.Optional(Type.String({ minLength: 1 })),
    SPOTIFY_CLIENT_SECRET: Type.Optional(Type.String({ minLength: 1 })),
    /** Country (ISO 3166-1 alpha-2) the Spotify catalog is read in; an app token needs one. */
    SPOTIFY_MARKET: Type.String({ default: "US", pattern: "^[A-Z]{2}$" }),
    /** Most older Posts one Source loads after its first Subscription. */
    OLDER_POSTS_CAP: Type.Integer({ default: 1_000, minimum: 1 }),
    /** Pages of older Posts read per second across all instances. */
    OLDER_POSTS_PAGES_PER_SECOND: Type.Number({
        default: 2,
        exclusiveMinimum: 0,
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

export const configPlugin = fp<ConfigPluginOptions>(
    async function configPlugin(fastify, options) {
        fastify.decorate("config", options.config)
    },
    {
        name: "config",
    },
)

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
