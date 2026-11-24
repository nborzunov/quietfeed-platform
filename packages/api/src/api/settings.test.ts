import assert from "node:assert/strict"
import { test } from "node:test"
import cookie from "@fastify/cookie"
import {
    serializerCompiler,
    validatorCompiler,
    type ZodTypeProvider,
} from "@fastify/type-provider-zod"
import Fastify from "fastify"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { User } from "../domain/users/user.js"
import { memoryRepositories } from "../test/support/memoryRepositories.js"
import { settingsRoutes } from "./settings.js"

const now = new Date("2026-11-23T12:00:00.000Z")
const user = new User({ id: "u1", email: "reader@example.com", createdAt: now })
const links = {
    zebra: "https://example.com/zebra.xml",
    apple: "https://example.com/apple.xml",
    mango: "https://example.com/mango.xml",
}

async function start() {
    const repositories = memoryRepositories({
        users: [user],
        sources: [
            new Source({
                rssLink: links.zebra,
                title: "Zebra",
                lastFetchAt: now,
            }),
            new Source({
                rssLink: links.apple,
                title: "apple",
                kind: "podcast",
                lastFetchAt: now,
            }),
            new Source({
                rssLink: links.mango,
                title: "Mango",
                lastFetchAt: now,
            }),
        ],
        subscriptions: [
            new Subscription({
                userId: "u1",
                rssLink: links.zebra,
                notify: true,
            }),
            new Subscription({ userId: "u1", rssLink: links.apple }),
            new Subscription({ userId: "u1", rssLink: links.mango }),
        ],
    })
    const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    await app.register(cookie)
    await app.register(
        settingsRoutes({
            deps: {
                settings: repositories.notificationSettings,
                subscriptions: repositories.subscriptions,
                sources: repositories.sources,
            },
            sessionUserId: async (token) =>
                token === "valid" ? user.id : undefined,
        }),
    )
    await app.ready()
    return { app, repositories }
}

const signedIn = { cookie: "session=valid" }

test("every settings route requires a session", async () => {
    const { app } = await start()
    for (const [method, url, payload] of [
        ["GET", "/settings"],
        ["PUT", "/settings/timezone", { timezone: "UTC" }],
        ["PUT", "/settings/channels", { email: false }],
        ["PATCH", "/settings/digest", { enabled: true }],
        ["GET", "/settings/subscriptions"],
        [
            "PATCH",
            "/settings/subscriptions/notify",
            { rssLink: links.apple, notify: true },
        ],
        ["POST", "/settings/subscriptions/notify/disable-all"],
    ] as const) {
        const response = await app.inject({
            method,
            url,
            payload,
            headers: { cookie: "session=stale" },
        })
        assert.equal(response.statusCode, 401, url)
    }
    await app.close()
})

test("settings default until changed", async () => {
    const { app } = await start()
    const response = await app.inject({
        method: "GET",
        url: "/settings",
        headers: signedIn,
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.headers["cache-control"], "no-store")
    assert.deepEqual(response.json().settings, {
        timezone: null,
        channels: { email: true },
        digest: {
            enabled: false,
            frequency: "daily",
            weekday: 5,
            time: "12:00",
            email: false,
        },
    })
    await app.close()
})

test("the time zone is saved and unknown zones are rejected", async () => {
    const { app } = await start()
    const saved = await app.inject({
        method: "PUT",
        url: "/settings/timezone",
        headers: signedIn,
        payload: { timezone: "Europe/Berlin" },
    })
    assert.equal(saved.json().settings.timezone, "Europe/Berlin")
    const rejected = await app.inject({
        method: "PUT",
        url: "/settings/timezone",
        headers: signedIn,
        payload: { timezone: "Mars/Olympus" },
    })
    assert.equal(rejected.statusCode, 400)
    assert.equal(rejected.json().error, "invalid-timezone")
    const reread = await app.inject({
        method: "GET",
        url: "/settings",
        headers: signedIn,
    })
    assert.equal(reread.json().settings.timezone, "Europe/Berlin")
    await app.close()
})

test("Digest changes are partial and keep other fields", async () => {
    const { app } = await start()
    await app.inject({
        method: "PATCH",
        url: "/settings/digest",
        headers: signedIn,
        payload: { enabled: true, frequency: "weekly", email: true },
    })
    const response = await app.inject({
        method: "PATCH",
        url: "/settings/digest",
        headers: signedIn,
        payload: { time: "08:30" },
    })
    assert.deepEqual(response.json().settings.digest, {
        enabled: true,
        frequency: "weekly",
        weekday: 5,
        time: "08:30",
        email: true,
    })
    const invalid = await app.inject({
        method: "PATCH",
        url: "/settings/digest",
        headers: signedIn,
        payload: { time: "25:00" },
    })
    assert.equal(invalid.statusCode, 400)
    const empty = await app.inject({
        method: "PATCH",
        url: "/settings/digest",
        headers: signedIn,
        payload: {},
    })
    assert.equal(empty.statusCode, 400)
    await app.close()
})

test("turning global Email off and on changes no saved Email choice", async () => {
    const { app } = await start()
    await app.inject({
        method: "PATCH",
        url: "/settings/digest",
        headers: signedIn,
        payload: { email: true },
    })
    await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: links.zebra, email: true },
    })
    const off = await app.inject({
        method: "PUT",
        url: "/settings/channels",
        headers: signedIn,
        payload: { email: false },
    })
    assert.equal(off.json().settings.channels.email, false)
    assert.equal(off.json().settings.digest.email, true)
    await app.inject({
        method: "PUT",
        url: "/settings/channels",
        headers: signedIn,
        payload: { email: true },
    })
    const list = await app.inject({
        method: "GET",
        url: "/settings/subscriptions",
        headers: signedIn,
    })
    assert.equal(
        list
            .json()
            .subscriptions.find(
                (s: { rssLink: string }) => s.rssLink === links.zebra,
            ).email,
        true,
    )
    const settings = await app.inject({
        method: "GET",
        url: "/settings",
        headers: signedIn,
    })
    assert.equal(settings.json().settings.digest.email, true)
    await app.close()
})

test("Subscriptions list Notify-on first, then by title", async () => {
    const { app } = await start()
    const response = await app.inject({
        method: "GET",
        url: "/settings/subscriptions",
        headers: signedIn,
    })
    assert.deepEqual(
        response
            .json()
            .subscriptions.map((s: { feedTitle: string }) => s.feedTitle),
        ["Zebra", "apple", "Mango"],
    )
    await app.close()
})

test("turning Notify on preselects the global Email channel", async () => {
    const { app } = await start()
    const on = await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: links.apple, notify: true },
    })
    assert.equal(on.json().subscription.notify, true)
    assert.equal(on.json().subscription.email, true)

    await app.inject({
        method: "PUT",
        url: "/settings/channels",
        headers: signedIn,
        payload: { email: false },
    })
    const withoutEmail = await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: links.mango, notify: true },
    })
    assert.equal(withoutEmail.json().subscription.email, false)
    await app.close()
})

test("an explicit Email choice wins and a Subscription must be active", async () => {
    const { app } = await start()
    const explicit = await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: links.apple, notify: true, email: false },
    })
    assert.equal(explicit.json().subscription.email, false)
    const stranger = await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: "https://example.com/other.xml", notify: true },
    })
    assert.equal(stranger.statusCode, 400)
    assert.equal(stranger.json().error, "not-subscribed")
    await app.close()
})

test("disable-all turns Notify off, keeps Email choices and reports the count", async () => {
    const { app, repositories } = await start()
    await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: links.apple, notify: true, email: true },
    })
    const response = await app.inject({
        method: "POST",
        url: "/settings/subscriptions/notify/disable-all",
        headers: signedIn,
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().disabled, 2)
    assert.equal(await repositories.subscriptions.countNotify("u1"), 0)
    const apple = await repositories.subscriptions.find("u1", links.apple)
    assert.equal(apple?.notifyEmail, true)
    await app.close()
})

test("Notify survives unsubscribe and resubscribe", async () => {
    const { app, repositories } = await start()
    await repositories.subscriptions.delete("u1", links.zebra)
    const hidden = await app.inject({
        method: "GET",
        url: "/settings/subscriptions",
        headers: signedIn,
    })
    assert.equal(hidden.json().subscriptions.length, 2)
    await repositories.subscriptions.create(
        new Subscription({ userId: "u1", rssLink: links.zebra }),
    )
    const back = await repositories.subscriptions.find("u1", links.zebra)
    assert.equal(back?.notify, true)
    await app.close()
})
