import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { User } from "../domain/users/user.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { memoryRepositories } from "../test/support/memoryRepositories.js"
import { shortcutRoutes } from "./shortcuts.js"

const now = new Date("2026-11-28T12:00:00.000Z")
const user = new User({ id: "u1", email: "reader@example.com", createdAt: now })
const signedIn = { cookie: "session=valid" }

function start(t: TestContext, sessionUser = user.id) {
    const repositories = memoryRepositories({ users: [user] })
    return createRouteTestApp(
        t,
        shortcutRoutes({
            deps: { shortcuts: repositories.shortcuts },
            sessionUserId: async (token) =>
                token === "valid" ? sessionUser : undefined,
        }),
    )
}

const put = (action: string, binding: string) => ({
    method: "PUT" as const,
    url: `/settings/shortcuts/${encodeURIComponent(action)}`,
    payload: { binding },
    headers: signedIn,
})

test("every shortcut route requires a session", async (t) => {
    const app = await start(t)
    for (const [method, url, payload] of [
        ["GET", "/settings/shortcuts"],
        ["PUT", "/settings/shortcuts/post.next", { binding: "q" }],
        ["DELETE", "/settings/shortcuts/post.next"],
        ["DELETE", "/settings/shortcuts"],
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

test("a session whose user row is gone gets signed-out", async (t) => {
    const app = await start(t, "erased")
    for (const [method, url, payload] of [
        ["GET", "/settings/shortcuts"],
        ["PUT", "/settings/shortcuts/post.next", { binding: "q" }],
        ["DELETE", "/settings/shortcuts"],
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

test("shortcuts start with no custom keys and are never cached", async (t) => {
    const app = await start(t)
    const response = await app.inject({
        method: "GET",
        url: "/settings/shortcuts",
        headers: signedIn,
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.headers["cache-control"], "no-store")
    assert.deepEqual(response.json(), { ok: true, shortcuts: { custom: {} } })
})

test("a change is saved for the account and read back", async (t) => {
    const app = await start(t)
    const changed = await app.inject(put("subscription.refresh", "Shift+R"))
    assert.equal(changed.statusCode, 200)
    assert.deepEqual(changed.json().shortcuts.custom, {
        "subscription.refresh": "shift+r",
    })
    const read = await app.inject({
        method: "GET",
        url: "/settings/shortcuts",
        headers: signedIn,
    })
    assert.deepEqual(read.json().shortcuts.custom, {
        "subscription.refresh": "shift+r",
    })
})

test("a key another action uses is refused with 409 naming that action", async (t) => {
    const app = await start(t)
    const response = await app.inject(put("subscription.refresh", "s"))
    assert.equal(response.statusCode, 409)
    assert.equal(response.json().error, "shortcut-conflict")
    assert.equal(response.json().conflictWith, "post.later")
})

test("reserved, malformed and unknown changes are refused with 400", async (t) => {
    const app = await start(t)
    for (const [action, binding, code] of [
        ["post.next", "space", "shortcut-reserved"],
        ["post.next", "ctrl+g n", "invalid-shortcut"],
        ["unsubscribe", "u", "invalid-shortcut"],
    ]) {
        const response = await app.inject(put(action, binding))
        assert.equal(response.statusCode, 400, binding)
        assert.equal(response.json().error, code, binding)
    }
})

test("reset one action, then reset all", async (t) => {
    const app = await start(t)
    await app.inject(put("subscription.refresh", "shift+r"))
    await app.inject(put("post.later", "shift+l"))
    const one = await app.inject({
        method: "DELETE",
        url: "/settings/shortcuts/post.later",
        headers: signedIn,
    })
    assert.deepEqual(one.json().shortcuts.custom, {
        "subscription.refresh": "shift+r",
    })
    const all = await app.inject({
        method: "DELETE",
        url: "/settings/shortcuts",
        headers: signedIn,
    })
    assert.equal(all.statusCode, 200)
    assert.deepEqual(all.json().shortcuts.custom, {})
})
