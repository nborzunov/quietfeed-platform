import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { User } from "../domain/users/user.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { featuresOff } from "../test/support/featuresOff.js"
import { testStorage } from "../test/support/testStorage.js"
import { MAX_MUTE_RULES, MuteRule } from "../domain/muting/muteRule.js"
import { muteRuleRoutes } from "./muteRules.js"

const now = new Date("2026-12-01T12:00:00.000Z")
const user = new User({ id: "u1", email: "reader@example.com", createdAt: now })
const blog = "https://example.com/a.xml"

async function start(t: TestContext) {
    const storage = await testStorage({
        users: [user],
        sources: [
            new Source({ rssLink: blog, title: "Blog", lastFetchAt: now }),
        ],
        subscriptions: [new Subscription({ userId: user.id, rssLink: blog })],
    })
    const app = await createRouteTestApp(
        t,
        muteRuleRoutes({
            deps: {
                ...featuresOff,
                ...storage,
                now: () => now,
                newId: () => "r1",
            },
            sessionUserId: async (token) =>
                token === "valid" ? user.id : undefined,
        }),
    )
    const call = async (method: string, url: string, payload?: object) => {
        const response = await app.inject({
            method: method as "GET",
            url,
            payload,
            headers: { cookie: "session=valid" },
        })
        return { status: response.statusCode, body: response.json() }
    }
    return { app, call, storage }
}

const rule = {
    phrase: "  give   away ",
    field: "title",
    scope: { kind: "subscription", rssLink: blog },
    duration: "7d",
}

test("every Mute rule route requires a session", async (t) => {
    const { app } = await start(t)
    for (const [method, url, payload] of [
        ["GET", "/mute-rules", undefined],
        ["POST", "/mute-rules", rule],
        ["PUT", "/mute-rules/r1", rule],
        ["DELETE", "/mute-rules/r1", undefined],
        ["POST", "/mute-rules/unmute", { postId: "p" }],
        ["POST", "/mute-rules/hide-shorts", { rssLink: blog, hide: true }],
    ] as const) {
        const response = await app.inject({ method, url, payload })
        assert.equal(response.statusCode, 401, `${method} ${url}`)
    }
})

test("a rule is created, listed, edited and deleted", async (t) => {
    const { call } = await start(t)
    const created = await call("POST", "/mute-rules", rule)
    assert.equal(created.status, 200)
    assert.deepEqual([created.body.ruleId, created.body.count], ["r1", 0])
    const view = {
        id: "r1",
        phrase: "give away",
        field: "title",
        scope: rule.scope,
        scopeName: "Blog",
        expiresAt: "2026-12-08T12:00:00.000Z",
        expired: false,
        mutedCount: 0,
    }
    assert.deepEqual((await call("GET", "/mute-rules")).body.rules, [view])

    const edited = await call("PUT", "/mute-rules/r1", {
        phrase: "live",
        field: "titleAndText",
        scope: { kind: "all" },
    })
    assert.equal(edited.status, 200)
    const { scopeName: _gone, ...rest } = view
    assert.deepEqual((await call("GET", "/mute-rules")).body.rules, [
        {
            ...rest,
            phrase: "live",
            field: "titleAndText",
            scope: { kind: "all" },
        },
    ])
    assert.deepEqual((await call("DELETE", "/mute-rules/r1")).body, {
        ok: true,
        unmuted: 0,
    })
    assert.deepEqual((await call("GET", "/mute-rules")).body.rules, [])
})

test("what can't be saved says why", async (t) => {
    const { call, storage } = await start(t)
    const failure = async (method: string, url: string, body: object) => {
        const response = await call(method, url, body)
        return [response.status, response.body.error]
    }
    assert.deepEqual(
        await failure("POST", "/mute-rules", { ...rule, phrase: " " }),
        [400, "invalid-mute-rule"],
    )
    assert.deepEqual(
        await failure("POST", "/mute-rules", {
            ...rule,
            phrase: "x".repeat(101),
        }),
        [400, "invalid-mute-rule"],
    )
    assert.deepEqual(
        await failure("POST", "/mute-rules", {
            ...rule,
            scope: { kind: "topic", topicId: "none" },
        }),
        [404, "topic-not-found"],
    )
    assert.deepEqual(await failure("PUT", "/mute-rules/none", rule), [
        404,
        "mute-rule-not-found",
    ])
    assert.deepEqual(
        await failure("POST", "/mute-rules/unmute", { postId: "none" }),
        [404, "post-not-found"],
    )
    assert.deepEqual(
        await failure("POST", "/mute-rules/hide-shorts", {
            rssLink: blog,
            hide: true,
        }),
        [400, "shorts-not-supported"],
    )
    for (let index = 0; index < MAX_MUTE_RULES; index++)
        await storage.muteRules.create(
            new MuteRule({
                id: `full-${index}`,
                userId: user.id,
                phrase: "x",
                field: "title",
                scope: { kind: "all" },
                createdAt: now,
            }),
        )
    assert.deepEqual(await failure("POST", "/mute-rules", rule), [
        409,
        "too-many-mute-rules",
    ])
})
