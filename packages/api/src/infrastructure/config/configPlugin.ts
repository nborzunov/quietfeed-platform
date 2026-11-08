import fp from "fastify-plugin"
import envSchema from "env-schema"
import { Type, type Static } from "@sinclair/typebox"

const schema = Type.Object({
    PORT: Type.Number({ default: 3000 }),
    HOST: Type.String({ default: "0.0.0.0" }),
    DATABASE_URL: Type.String({ minLength: 1 }),
    LOG_LEVEL: Type.Union([
        Type.Literal("trace"),
        Type.Literal("debug"),
        Type.Literal("info"),
        Type.Literal("warn"),
        Type.Literal("error"),
        Type.Literal("fatal"),
    ], { default: "info" }),
    SESSION_SECRET: Type.String({ minLength: 32 }),
    WEB_ORIGIN: Type.String({ default: "http://localhost:5173", minLength: 1 }),
    COOKIE_SECURE: Type.Union([
        Type.Literal("true"),
        Type.Literal("false"),
    ], { default: "false" }),
    NODE_ENV: Type.Optional(Type.Union([
        Type.Literal("development"),
        Type.Literal("test"),
        Type.Literal("production"),
    ])),
    RESEND_API_KEY: Type.Optional(Type.String()),
    MAIL_FROM: Type.Optional(Type.String()),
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

export const configPlugin = fp<ConfigPluginOptions>(async function configPlugin(fastify, options) {
    fastify.decorate("config", options.config)
}, {
    name: "config",
})
