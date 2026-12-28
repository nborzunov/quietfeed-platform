import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { User } from "../domain/users/user.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { testStorage } from "../test/support/testStorage.js"
import type { SubscriptionNotifyView } from "./contracts/index.js"
import { settingsRoutes } from "./settings.js"

const now = new Date("2026-11-23T12:00:00.000Z")
const user = new User({ id: "u1", email: "reader@example.com", createdAt: now })
const links = {
    zebra: "https://example.com/zebra.xml",
    apple: "https://example.com/apple.xml",
    mango: "https://example.com/mango.xml",
    removed: "https://example.com/removed.xml",
}

async function start(
    t: TestContext,
    sessionUser = user.id,
    pushAvailable = true,
) {
    const repositories = await testStorage({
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
            new Source({
                rssLink: links.removed,
                title: "Removed",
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
            new Subscription({
                userId: "u1",
                rssLink: links.removed,
                notify: true,
                removedAt: now,
            }),
        ],
    })
    return createRouteTestApp(
        t,
        settingsRoutes({
            deps: {
                settings: repositories.notificationSettings,
                subscriptions: repositories.subscriptions,
                sources: repositories.sources,
                searchSettings: repositories.searchSettings,
            },
            sessionUserId: async (token) =>
                token === "valid" ? sessionUser : undefined,
            pushAvailable,
        }),
    )
}

const signedIn = { cookie: "session=valid" }

test("every settings route requires a session", async (t) => {
    const app = await start(t)
    for (const [method, url, payload] of [
        ["GET", "/settings"],
        ["PUT", "/settings/timezone", { timezone: "UTC" }],
        ["PUT", "/settings/channels", { email: false }],
        ["PATCH", "/settings/digest", { enabled: true }],
        ["PUT", "/settings/search", { text: false }],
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
})

test("a session whose user row is gone gets signed-out, never made-up settings", async (t) => {
    const app = await start(t, "erased")
    for (const [method, url, payload] of [
        ["GET", "/settings"],
        ["PUT", "/settings/timezone", { timezone: "Europe/Berlin" }],
        ["PUT", "/settings/channels", { email: false }],
        ["PATCH", "/settings/digest", { enabled: true }],
        ["PUT", "/settings/search", { text: false }],
    ] as const) {
        const response = await app.inject({
            method,
            url,
            payload,
            headers: signedIn,
        })
        assert.equal(response.statusCode, 401, url)
        assert.equal(response.json().error, "signed-out", url)
    }
})

test("settings default until changed", async (t) => {
    const app = await start(t)
    const response = await app.inject({
        method: "GET",
        url: "/settings",
        headers: signedIn,
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.headers["cache-control"], "no-store")
    assert.deepEqual(response.json().settings, {
        timezone: null,
        channels: { email: true, push: false },
        digest: {
            enabled: false,
            frequency: "daily",
            weekday: 5,
            time: "12:00",
            email: false,
            push: false,
        },
        search: { text: true },
    })
})

test("searching inside Posts is turned off and on for that reader, whatever else is saved", async (t) => {
    const app = await start(t)
    const send = async (method: "GET" | "PUT", url: string, payload?: object) =>
        (await app.inject({ method, url, payload, headers: signedIn })).json()
            .settings
    assert.deepEqual(
        (await send("PUT", "/settings/search", { text: false })).search,
        { text: false },
    )
    const zoned = await send("PUT", "/settings/timezone", {
        timezone: "Europe/Berlin",
    })
    assert.deepEqual(zoned.search, { text: false })
    assert.equal(zoned.timezone, "Europe/Berlin")
    assert.deepEqual(await send("GET", "/settings"), zoned)
    assert.deepEqual(await send("PUT", "/settings/search", { text: true }), {
        ...zoned,
        search: { text: true },
    })
})

test("the time zone is saved and unknown zones are rejected", async (t) => {
    const app = await start(t)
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
    const empty = await app.inject({
        method: "PUT",
        url: "/settings/timezone",
        headers: signedIn,
        payload: { timezone: "" },
    })
    assert.equal(empty.statusCode, 400)
    const reread = await app.inject({
        method: "GET",
        url: "/settings",
        headers: signedIn,
    })
    assert.equal(reread.json().settings.timezone, "Europe/Berlin")
})

test("Digest changes are partial and keep other fields", async (t) => {
    const app = await start(t)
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
        push: false,
    })
    for (const payload of [
        { time: "25:00" },
        { weekday: 0 },
        { frequency: "monthly" },
        {},
    ]) {
        const invalid = await app.inject({
            method: "PATCH",
            url: "/settings/digest",
            headers: signedIn,
            payload,
        })
        assert.equal(invalid.statusCode, 400, JSON.stringify(payload))
    }
    const saved = await app.inject({
        method: "GET",
        url: "/settings",
        headers: signedIn,
    })
    assert.deepEqual(
        saved.json().settings.digest,
        response.json().settings.digest,
    )
})

test("turning global Email off and on changes no saved Email choice", async (t) => {
    const app = await start(t)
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
            .json<{ subscriptions: SubscriptionNotifyView[] }>()
            .subscriptions.find((s) => s.rssLink === links.zebra)?.email,
        true,
    )
    const settings = await app.inject({
        method: "GET",
        url: "/settings",
        headers: signedIn,
    })
    assert.equal(settings.json().settings.digest.email, true)
})

test("active Subscriptions list Notify-on first, then by title", async (t) => {
    const app = await start(t)
    const response = await app.inject({
        method: "GET",
        url: "/settings/subscriptions",
        headers: signedIn,
    })
    assert.deepEqual(
        response
            .json<{ subscriptions: SubscriptionNotifyView[] }>()
            .subscriptions.map((s) => s.feedTitle),
        ["Zebra", "apple", "Mango"],
    )
})

test("turning Notify on uses the reader's saved global Email setting", async (t) => {
    const app = await start(t)
    const channels = await app.inject({
        method: "PUT",
        url: "/settings/channels",
        headers: signedIn,
        payload: { email: false },
    })
    assert.equal(channels.statusCode, 200)
    const withoutEmail = await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: links.mango, notify: true },
    })
    assert.equal(withoutEmail.statusCode, 200)
    assert.deepEqual(withoutEmail.json().subscription, {
        rssLink: links.mango,
        feedTitle: "Mango",
        notify: true,
        email: false,
        push: false,
    })
})

test("Push is a second channel: each changes alone, and Notify preselects it once it is on", async (t) => {
    const app = await start(t)
    const send = async (
        method: "GET" | "PUT" | "PATCH",
        url: string,
        payload?: object,
    ) => {
        const response = await app.inject({
            method,
            url,
            payload,
            headers: signedIn,
        })
        assert.equal(response.statusCode, 200, response.body)
        return response.json()
    }
    const on = await send("PUT", "/settings/channels", { push: true })
    assert.deepEqual(on.settings.channels, { email: true, push: true })
    const digest = await send("PATCH", "/settings/digest", { push: true })
    assert.deepEqual(
        [digest.settings.digest.push, digest.settings.digest.email],
        [true, false],
    )
    const { subscription } = await send(
        "PATCH",
        "/settings/subscriptions/notify",
        { rssLink: links.mango, notify: true },
    )
    assert.deepEqual([subscription.email, subscription.push], [true, true])

    const off = await send("PUT", "/settings/channels", { push: false })
    assert.deepEqual(off.settings.channels, { email: true, push: false })
    assert.equal(off.settings.digest.push, true)
    const saved = await send("PATCH", "/settings/subscriptions/notify", {
        rssLink: links.mango,
        email: false,
    })
    assert.deepEqual(
        [saved.subscription.email, saved.subscription.push],
        [false, true],
    )
    const empty = await app.inject({
        method: "PUT",
        url: "/settings/channels",
        payload: {},
        headers: signedIn,
    })
    assert.equal(empty.statusCode, 400)
})

test("a server without push keys has no Push channel, whatever was saved", async (t) => {
    const app = await start(t, user.id, false)
    const response = await app.inject({
        method: "PUT",
        url: "/settings/channels",
        payload: { push: true },
        headers: signedIn,
    })
    assert.deepEqual(response.json().settings.channels, {
        email: true,
        push: null,
    })
})

test("an explicit Email choice wins and a Subscription must be active", async (t) => {
    const app = await start(t)
    const explicit = await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: links.apple, notify: true, email: false },
    })
    assert.equal(explicit.json().subscription.email, false)
    const inactive = await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: links.removed, notify: true },
    })
    assert.equal(inactive.statusCode, 400)
    assert.equal(inactive.json().error, "not-subscribed")
    const noChange = await app.inject({
        method: "PATCH",
        url: "/settings/subscriptions/notify",
        headers: signedIn,
        payload: { rssLink: links.apple },
    })
    assert.equal(noChange.statusCode, 400)
})

test("disable-all turns Notify off, keeps Email choices and reports the count", async (t) => {
    const app = await start(t)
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
    const list = await app.inject({
        method: "GET",
        url: "/settings/subscriptions",
        headers: signedIn,
    })
    assert.equal(list.statusCode, 200)
    const { subscriptions } = list.json<{
        subscriptions: SubscriptionNotifyView[]
    }>()
    assert.deepEqual(
        Object.fromEntries(
            subscriptions.map(({ rssLink, notify, email }) => [
                rssLink,
                { notify, email },
            ]),
        ),
        {
            [links.apple]: { notify: false, email: true },
            [links.mango]: { notify: false, email: false },
            [links.zebra]: { notify: false, email: false },
        },
    )
})
