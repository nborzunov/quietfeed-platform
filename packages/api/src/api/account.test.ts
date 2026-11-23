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
import { accountRoutes } from "./account.js"

const now = new Date("2026-11-23T12:00:00.000Z")
const user = new User({ id: "u1", email: "reader@example.com", createdAt: now })

async function start(options: { rateLimitMax?: number } = {}) {
    const erased: string[] = []
    const mailed: string[] = []
    const repositories = memoryRepositories({
        sources: [
            new Source({
                rssLink: "https://example.com/feed.xml",
                title: "Feed",
                lastFetchAt: now,
            }),
        ],
        subscriptions: [
            new Subscription({
                userId: "u1",
                rssLink: "https://example.com/feed.xml",
            }),
        ],
    })
    const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    await app.register(cookie)
    await app.register(
        accountRoutes({
            deps: {
                ...repositories,
                accountData: {
                    async collect() {
                        return { profile: [{ id: "u1" }] }
                    },
                    async erase(target) {
                        erased.push(target.id)
                    },
                },
                mailer: {
                    async sendAccountDeleted(email) {
                        mailed.push(email)
                    },
                },
                now: () => now,
            },
            sessionUser: async (token) => (token === "valid" ? user : null),
            secureCookie: false,
            rateLimitMax: options.rateLimitMax,
        }),
    )
    await app.ready()
    return { app, erased, mailed }
}

const signedIn = { cookie: "session=valid" }

test("every account route requires a session", async () => {
    const { app, erased } = await start()
    for (const [method, url] of [
        ["GET", "/account/export"],
        ["GET", "/account/export/subscriptions"],
        ["DELETE", "/account"],
    ] as const) {
        const response = await app.inject({
            method,
            url,
            headers: { cookie: "session=stale" },
            payload:
                method === "DELETE" ? { confirmation: user.email } : undefined,
        })
        assert.equal(response.statusCode, 401, url)
    }
    assert.deepEqual(erased, [])
    await app.close()
})

test("the full export downloads as dated JSON", async () => {
    const { app } = await start()
    const response = await app.inject({
        method: "GET",
        url: "/account/export",
        headers: signedIn,
    })
    assert.equal(response.statusCode, 200)
    assert.match(
        response.headers["content-type"] as string,
        /application\/json/,
    )
    assert.equal(
        response.headers["content-disposition"],
        'attachment; filename="media-crawler-export-2026-11-23.json"',
    )
    assert.equal(response.headers["cache-control"], "no-store")
    assert.deepEqual(response.json(), {
        formatVersion: 2,
        exportedAt: now.toISOString(),
        sections: { profile: [{ id: "u1" }] },
    })
    await app.close()
})

test("the subscriptions export downloads as dated OPML", async () => {
    const { app } = await start()
    const response = await app.inject({
        method: "GET",
        url: "/account/export/subscriptions",
        headers: signedIn,
    })
    assert.equal(response.statusCode, 200)
    assert.match(response.headers["content-type"] as string, /text\/x-opml/)
    assert.equal(
        response.headers["content-disposition"],
        'attachment; filename="media-crawler-subscriptions-2026-11-23.opml"',
    )
    assert.match(response.body, /xmlUrl="https:\/\/example.com\/feed.xml"/)
    await app.close()
})

test("deletion with a mismatched email is refused and keeps the session", async () => {
    const { app, erased } = await start()
    const response = await app.inject({
        method: "DELETE",
        url: "/account",
        headers: signedIn,
        payload: { confirmation: "other@example.com" },
    })
    assert.equal(response.statusCode, 400)
    assert.equal(response.json().error, "not-confirmed")
    assert.equal(response.headers["set-cookie"], undefined)
    assert.deepEqual(erased, [])
    await app.close()
})

test("confirmed deletion erases, notifies and clears the session cookie", async () => {
    const { app, erased, mailed } = await start()
    const response = await app.inject({
        method: "DELETE",
        url: "/account",
        headers: signedIn,
        payload: { confirmation: " READER@example.com " },
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true })
    assert.deepEqual(erased, ["u1"])
    assert.deepEqual(mailed, ["reader@example.com"])
    assert.match(
        String(response.headers["set-cookie"]),
        /session=;.*Expires=Thu, 01 Jan 1970/,
    )
    await app.close()
})

test("exports are throttled per session", async () => {
    const { app } = await start({ rateLimitMax: 2 })
    const statuses: number[] = []
    for (let attempt = 0; attempt < 3; attempt++) {
        const response = await app.inject({
            method: "GET",
            url: "/account/export",
            headers: signedIn,
        })
        statuses.push(response.statusCode)
    }
    assert.deepEqual(statuses, [200, 200, 429])
    await app.close()
})
