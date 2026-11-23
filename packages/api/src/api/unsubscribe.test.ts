import assert from "node:assert/strict"
import { test } from "node:test"
import {
    serializerCompiler,
    validatorCompiler,
    type ZodTypeProvider,
} from "@fastify/type-provider-zod"
import Fastify from "fastify"
import { unsubscribeTokens } from "../application/notifications/unsubscribeTokens.js"
import {
    deliveryWorld,
    RSS_LINK,
    TEST_SECRET,
    USER_ID,
} from "../test/support/deliveryFixtures.js"
import { unsubscribeRoutes } from "./unsubscribe.js"

const issuedAt = new Date("2026-11-23T12:00:00.000Z")

async function start() {
    const world = deliveryWorld()
    const tokens = unsubscribeTokens(TEST_SECRET)
    const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    await app.register(unsubscribeRoutes({ ...world.repositories, tokens }))
    await app.ready()
    const sourceToken = tokens.sign(
        { purpose: "source_email", userId: USER_ID, rssLink: RSS_LINK },
        issuedAt,
    )
    const digestToken = tokens.sign(
        { purpose: "digest_email", userId: USER_ID },
        issuedAt,
    )
    return { app, world, sourceToken, digestToken }
}

async function savedChoices(world: ReturnType<typeof deliveryWorld>) {
    const settings = await world.repositories.notificationSettings.find(USER_ID)
    const subscription = await world.repositories.subscriptions.find(
        USER_ID,
        RSS_LINK,
    )
    return {
        globalEmail: settings?.emailEnabled,
        digestEmail: settings?.digest.email,
        notify: subscription?.notify,
        sourceEmail: subscription?.notifyEmail,
    }
}

test("preview describes the link without changing anything", async () => {
    const { app, world, sourceToken, digestToken } = await start()
    const before = await savedChoices(world)

    const source = await app.inject({
        method: "GET",
        url: `/unsubscribe?token=${encodeURIComponent(sourceToken)}`,
    })
    assert.equal(source.statusCode, 200)
    assert.equal(source.headers["cache-control"], "no-store")
    assert.deepEqual(source.json(), {
        ok: true,
        purpose: "source_email",
        rssLink: RSS_LINK,
        feedTitle: "Example Feed",
    })
    const digest = await app.inject({
        method: "GET",
        url: `/unsubscribe?token=${encodeURIComponent(digestToken)}`,
    })
    assert.deepEqual(digest.json(), { ok: true, purpose: "digest_email" })
    assert.deepEqual(await savedChoices(world), before)
})

test("stop emails from this Source unchecks only that Subscription's Email", async () => {
    const { app, world, sourceToken } = await start()
    for (let round = 0; round < 2; round++) {
        const response = await app.inject({
            method: "POST",
            url: "/unsubscribe",
            payload: { token: sourceToken },
        })
        assert.equal(response.statusCode, 200)
        assert.equal(response.json().purpose, "source_email")
    }
    assert.deepEqual(await savedChoices(world), {
        globalEmail: true,
        digestEmail: true,
        notify: true,
        sourceEmail: false,
    })
})

test("stop digest emails unchecks only Digest Email", async () => {
    const { app, world, digestToken } = await start()
    const response = await app.inject({
        method: "POST",
        url: "/unsubscribe",
        payload: { token: digestToken },
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(await savedChoices(world), {
        globalEmail: true,
        digestEmail: false,
        notify: true,
        sourceEmail: true,
    })
    const settings = await world.repositories.notificationSettings.find(USER_ID)
    assert.equal(settings?.digest.enabled, true)
})

test("RFC 8058 one-click accepts the form-encoded body and applies the token", async () => {
    const { app, world, sourceToken } = await start()
    const response = await app.inject({
        method: "POST",
        url: `/unsubscribe/one-click?token=${encodeURIComponent(sourceToken)}`,
        headers: { "content-type": "application/x-www-form-urlencoded" },
        payload: "List-Unsubscribe=One-Click",
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true })
    assert.equal((await savedChoices(world)).sourceEmail, false)
})

test("tampered, forged and foreign tokens are rejected without changes", async () => {
    const { app, world, sourceToken } = await start()
    const before = await savedChoices(world)
    const [body, signature] = sourceToken.split(".") as [string, string]
    const otherPurpose = Buffer.from(
        JSON.stringify({
            ...JSON.parse(Buffer.from(body, "base64url").toString()),
            p: "digest_email",
        }),
    ).toString("base64url")
    const forged = unsubscribeTokens(
        "another-secret-that-is-at-least-32-chars",
    ).sign({ purpose: "digest_email", userId: USER_ID }, issuedAt)
    const erasedUser = unsubscribeTokens(TEST_SECRET).sign(
        { purpose: "digest_email", userId: "gone" },
        issuedAt,
    )

    for (const token of [
        `${otherPurpose}.${signature}`,
        `${body}.${signature.slice(0, -2)}xx`,
        forged,
        erasedUser,
        "garbage",
    ]) {
        for (const request of [
            {
                method: "POST" as const,
                url: "/unsubscribe",
                payload: { token },
            },
            {
                method: "GET" as const,
                url: `/unsubscribe?token=${encodeURIComponent(token)}`,
            },
            {
                method: "POST" as const,
                url: `/unsubscribe/one-click?token=${encodeURIComponent(token)}`,
                headers: {
                    "content-type": "application/x-www-form-urlencoded",
                },
                payload: "List-Unsubscribe=One-Click",
            },
        ]) {
            const response = await app.inject(request)
            assert.equal(response.statusCode, 400, `${request.url} ${token}`)
            assert.equal(response.json().error, "invalid-token")
        }
    }
    assert.deepEqual(await savedChoices(world), before)
})
