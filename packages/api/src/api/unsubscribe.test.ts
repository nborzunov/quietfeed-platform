import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { unsubscribeTokens } from "../application/notifications/unsubscribeTokens.js"
import {
    deliveryWorld,
    RSS_LINK,
    TEST_SECRET,
    USER_ID,
} from "../test/support/deliveryFixtures.js"
import type {
    NotificationSettingsView,
    SubscriptionNotifyView,
} from "./contracts/index.js"
import { settingsRoutes } from "./settings.js"
import { unsubscribeRoutes } from "./unsubscribe.js"

const issuedAt = new Date("2026-11-23T12:00:00.000Z")

async function start(t: TestContext) {
    const { repositories, tokens } = await deliveryWorld()
    const app = await createRouteTestApp(
        t,
        unsubscribeRoutes({ ...repositories, tokens }),
        settingsRoutes({
            pushAvailable: true,
            deps: {
                settings: repositories.notificationSettings,
                subscriptions: repositories.subscriptions,
                sources: repositories.sources,
                searchSettings: repositories.searchSettings,
            },
            sessionUserId: async (token) =>
                token === "valid" ? USER_ID : undefined,
        }),
    )
    const sourceToken = tokens.sign(
        { purpose: "source_email", userId: USER_ID, rssLink: RSS_LINK },
        issuedAt,
    )
    const digestToken = tokens.sign(
        { purpose: "digest_email", userId: USER_ID },
        issuedAt,
    )
    return { app, repositories, sourceToken, digestToken }
}

async function savedChoices(
    app: Awaited<ReturnType<typeof createRouteTestApp>>,
) {
    const headers = { cookie: "session=valid" }
    const settingsResponse = await app.inject({ url: "/settings", headers })
    const subsResponse = await app.inject({
        url: "/settings/subscriptions",
        headers,
    })
    assert.equal(settingsResponse.statusCode, 200)
    assert.equal(subsResponse.statusCode, 200)
    const { settings } = settingsResponse.json<{
        settings: NotificationSettingsView
    }>()
    const { subscriptions } = subsResponse.json<{
        subscriptions: SubscriptionNotifyView[]
    }>()
    const subscription = subscriptions.find((sub) => sub.rssLink === RSS_LINK)
    assert.ok(subscription)
    return {
        globalEmail: settings.channels.email,
        digestEnabled: settings.digest.enabled,
        digestEmail: settings.digest.email,
        notify: subscription.notify,
        sourceEmail: subscription.email,
    }
}

test("preview describes the link without changing anything", async (t) => {
    const { app, sourceToken, digestToken } = await start(t)
    const before = await savedChoices(app)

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
    assert.deepEqual(await savedChoices(app), before)
})

test("stop emails from this Source unchecks only that Subscription's Email", async (t) => {
    const { app, sourceToken } = await start(t)
    for (let round = 0; round < 2; round++) {
        const response = await app.inject({
            method: "POST",
            url: "/unsubscribe",
            payload: { token: sourceToken },
        })
        assert.equal(response.statusCode, 200)
        assert.equal(response.json().purpose, "source_email")
    }
    assert.deepEqual(await savedChoices(app), {
        globalEmail: true,
        digestEnabled: true,
        digestEmail: true,
        notify: true,
        sourceEmail: false,
    })
})

test("stopping a removed Subscription's emails keeps Email off after resubscribing", async (t) => {
    const { app, repositories, sourceToken } = await start(t)
    const subscription = await repositories.subscriptions.find(
        USER_ID,
        RSS_LINK,
    )
    assert.ok(subscription?.notifyEmail)
    await repositories.subscriptions.delete(USER_ID, RSS_LINK)

    const response = await app.inject({
        method: "POST",
        url: "/unsubscribe",
        payload: { token: sourceToken },
    })
    assert.equal(response.statusCode, 200)

    await repositories.subscriptions.create(subscription)
    const choices = await savedChoices(app)
    assert.equal(choices.notify, true)
    assert.equal(choices.sourceEmail, false)
})

test("stop digest emails unchecks only Digest Email", async (t) => {
    const { app, digestToken } = await start(t)
    const response = await app.inject({
        method: "POST",
        url: "/unsubscribe",
        payload: { token: digestToken },
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(await savedChoices(app), {
        globalEmail: true,
        digestEnabled: true,
        digestEmail: false,
        notify: true,
        sourceEmail: true,
    })
})

test("RFC 8058 one-click accepts the form-encoded body and applies the token", async (t) => {
    const { app, sourceToken } = await start(t)
    const response = await app.inject({
        method: "POST",
        url: `/unsubscribe/one-click?token=${encodeURIComponent(sourceToken)}`,
        headers: { "content-type": "application/x-www-form-urlencoded" },
        payload: "List-Unsubscribe=One-Click",
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true })
    assert.equal((await savedChoices(app)).sourceEmail, false)
})

test("RFC 8058 one-click accepts a multipart body and applies the token", async (t) => {
    const { app, sourceToken } = await start(t)
    const boundary = "one-click-boundary"
    const response = await app.inject({
        method: "POST",
        url: `/unsubscribe/one-click?token=${encodeURIComponent(sourceToken)}`,
        headers: {
            "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload: [
            `--${boundary}`,
            'Content-Disposition: form-data; name="List-Unsubscribe"',
            "",
            "One-Click",
            `--${boundary}--`,
            "",
        ].join("\r\n"),
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true })
    assert.equal((await savedChoices(app)).sourceEmail, false)
})

test("tampered, forged and foreign tokens are rejected without changes", async (t) => {
    const { app, sourceToken } = await start(t)
    const before = await savedChoices(app)
    for (const request of [
        { method: "GET", url: "/unsubscribe" },
        { method: "POST", url: "/unsubscribe", payload: {} },
    ] as const) {
        assert.equal((await app.inject(request)).statusCode, 400)
    }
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
    assert.deepEqual(await savedChoices(app), before)
})
