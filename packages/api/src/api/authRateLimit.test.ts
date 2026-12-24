import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import cookie from "@fastify/cookie"
import {
    serializerCompiler,
    validatorCompiler,
} from "@fastify/type-provider-zod"
import Fastify, { type FastifyInstance } from "fastify"
import type { Redis } from "ioredis"
import type { AuthDeps } from "../application/auth/authDeps.js"
import { redisRateLimit } from "../infrastructure/redis/rateLimitStore.js"
import {
    closeRedisConnection,
    createRedisConnection,
    waitForRedis,
} from "../infrastructure/redis/redisConnection.js"
import { testStorage, type TestStorage } from "../test/support/testStorage.js"
import {
    skipWithoutDocker,
    startRedisContainer,
    type RedisContainer,
} from "../test/support/redisContainer.js"
import { authRoutes } from "./auth.js"
import { registerErrorHandling } from "./errors.js"

async function signInApp(
    storage: TestStorage,
    redis: Redis,
    max: number,
    mail: string[],
) {
    const auth: AuthDeps = {
        ...storage,
        mailer: {
            async sendSignInCode(email) {
                mail.push(email)
            },
        },
        sessionSecret: "test-session-secret-at-least-32-chars",
        now: () => new Date("2026-11-23T12:00:00.000Z"),
    }
    const app = Fastify({ logger: false })
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    registerErrorHandling(app)
    await app.register(cookie)
    await app.register(
        authRoutes({
            auth,
            secureCookie: false,
            search: { enabled: true, settings: storage.searchSettings },
            rateLimitMax: max,
            rateLimit: redisRateLimit(redis, {
                nameSpace: "test:auth:",
                failClosed: true,
            }),
        }),
    )
    await app.ready()
    return app
}

function requestCode(app: FastifyInstance, email: string) {
    return app.inject({
        method: "POST",
        url: "/auth/sign-in/request",
        payload: { email },
    })
}

test("sign-in code endpoints refuse requests when the rate limit store is unreachable", async () => {
    // Port 1 refuses connections, like a Redis that is down.
    const redis = createRedisConnection("redis://127.0.0.1:1", "command")
    redis.on("error", () => {})
    const mail: string[] = []
    const app = await signInApp(await testStorage(), redis, 10, mail)
    try {
        const request = await requestCode(app, "reader@example.com")
        assert.equal(request.statusCode, 503)
        assert.equal(request.json().error, "unavailable")

        const verify = await app.inject({
            method: "POST",
            url: "/auth/sign-in/verify",
            payload: { email: "reader@example.com", code: "123456" },
        })
        assert.equal(verify.statusCode, 503)
        assert.deepEqual(mail, [])
    } finally {
        await app.close()
        redis.disconnect()
    }
})

describe("shared sign-in rate limit", { skip: skipWithoutDocker() }, () => {
    let container: RedisContainer
    const connections: Redis[] = []

    before(async () => {
        container = await startRedisContainer()
    })

    after(async () => {
        await Promise.all(connections.map(closeRedisConnection))
        container?.remove()
    })

    test("two instances count requests against one limit", async () => {
        const mail: string[] = []
        const storage = await testStorage()
        const apps = await Promise.all(
            [0, 1].map(async () => {
                const redis = createRedisConnection(container.url, "command")
                connections.push(redis)
                assert.ok(await waitForRedis(redis))
                return signInApp(storage, redis, 2, mail)
            }),
        )
        try {
            const [first, second] = apps as [FastifyInstance, FastifyInstance]
            assert.equal(
                (await requestCode(first, "a@example.com")).statusCode,
                200,
            )
            assert.equal(
                (await requestCode(second, "b@example.com")).statusCode,
                200,
            )
            assert.equal(
                (await requestCode(first, "c@example.com")).statusCode,
                429,
            )
            assert.equal(
                (await requestCode(second, "d@example.com")).statusCode,
                429,
            )
            assert.deepEqual(mail, ["a@example.com", "b@example.com"])
        } finally {
            await Promise.all(apps.map((app) => app.close()))
        }
    })
})
