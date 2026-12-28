import assert from "node:assert/strict"
import { test } from "node:test"
import { assertProductionSettings, type Config } from "./configPlugin.js"

const production = {
    NODE_ENV: "production",
    REDIS_URL: "redis://redis.internal:6379",
    SESSION_SECRET: "a-real-secret-of-more-than-32-characters",
    WEB_ORIGIN: "https://reader.example",
    COOKIE_SECURE: "true",
    RESEND_API_KEY: "resend",
    MAIL_FROM: "Reader <reader@reader.example>",
    YOUTUBE_API_KEY: "youtube",
    SPOTIFY_CLIENT_ID: "id",
    SPOTIFY_CLIENT_SECRET: "secret",
    SEARCH_ENABLED: "false",
} satisfies Partial<Config>

test("production starts with every required setting", () => {
    assert.doesNotThrow(() => assertProductionSettings(production))
})

for (const name of [
    "RESEND_API_KEY",
    "MAIL_FROM",
    "YOUTUBE_API_KEY",
    "SPOTIFY_CLIENT_ID",
    "SPOTIFY_CLIENT_SECRET",
] as const)
    test(`production refuses to start without ${name}, or with a blank one`, () => {
        for (const value of [undefined, "  "])
            assert.throws(
                () =>
                    assertProductionSettings({ ...production, [name]: value }),
                new RegExp(`: ${name}$`),
            )
    })

for (const [name, value] of [
    ["REDIS_URL", "redis://localhost:6379"],
    ["WEB_ORIGIN", "http://localhost:5173"],
    ["COOKIE_SECURE", "false"],
    ["SESSION_SECRET", "local-dev-only-change-me-before-any-deploy"],
] as const)
    test(`production refuses to start with the development ${name}`, () => {
        assert.throws(
            () => assertProductionSettings({ ...production, [name]: value }),
            (error: Error) =>
                error.message.endsWith(`: ${name}`) &&
                !error.message.includes(value),
        )
    })

test("one error names everything there is to set", () => {
    assert.throws(
        () =>
            assertProductionSettings({
                ...production,
                MAIL_FROM: undefined,
                YOUTUBE_API_KEY: undefined,
                COOKIE_SECURE: "false",
            }),
        /MAIL_FROM.*YOUTUBE_API_KEY.*COOKIE_SECURE/s,
    )
})

test("development and tests start with the defaults", () => {
    for (const NODE_ENV of ["development", "test", undefined] as const)
        assert.doesNotThrow(() =>
            assertProductionSettings({
                NODE_ENV,
                REDIS_URL: "redis://localhost:6379",
                WEB_ORIGIN: "http://localhost:5173",
                COOKIE_SECURE: "false",
                SESSION_SECRET: "local-dev-only-change-me-before-any-deploy",
                SEARCH_ENABLED: "true",
            }),
        )
})

test("production shows global search only with an index it can sign in to", () => {
    const search = {
        SEARCH_ENABLED: "true",
        ELASTICSEARCH_URL: "http://elasticsearch.internal:9200",
        ELASTICSEARCH_PASSWORD: "elastic",
    } as const
    assert.doesNotThrow(() =>
        assertProductionSettings({ ...production, ...search }),
    )
    for (const name of ["ELASTICSEARCH_URL", "ELASTICSEARCH_PASSWORD"] as const)
        assert.throws(
            () =>
                assertProductionSettings({
                    ...production,
                    ...search,
                    [name]: " ",
                }),
            new RegExp(`: ${name}$`),
        )
})
