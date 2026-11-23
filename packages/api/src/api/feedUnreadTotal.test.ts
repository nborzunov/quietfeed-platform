import assert from "node:assert/strict"
import { test } from "node:test"
import cookie from "@fastify/cookie"
import {
    serializerCompiler,
    validatorCompiler,
    type ZodTypeProvider,
} from "@fastify/type-provider-zod"
import Fastify from "fastify"
import { UserPost } from "../domain/userPosts/userPost.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { memoryRepositories } from "../test/support/memoryRepositories.js"
import { feedRoutes, type FeedDeps } from "./feed.js"

const active = "https://example.com/active.xml"
const removed = "https://example.com/removed.xml"

async function start() {
    const repositories = memoryRepositories({
        subscriptions: [
            new Subscription({ userId: "u1", rssLink: active }),
            new Subscription({
                userId: "u1",
                rssLink: removed,
                removedAt: new Date("2026-11-01T00:00:00Z"),
            }),
        ],
        userPosts: [
            ...["a", "b", "c"].map(
                (id) =>
                    new UserPost({
                        userId: "u1",
                        postId: id,
                        rssLink: active,
                        readState: id === "c" ? "read" : "unread",
                    }),
            ),
            new UserPost({
                userId: "u1",
                postId: "gone",
                rssLink: removed,
                readState: "unread",
            }),
            new UserPost({
                userId: "u2",
                postId: "other",
                rssLink: active,
                readState: "unread",
            }),
        ],
    })
    const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    await app.register(cookie)
    await app.register(
        feedRoutes(repositories as unknown as FeedDeps, async (token) =>
            token === "valid" ? "u1" : undefined,
        ),
    )
    await app.ready()
    return app
}

test("the unread total counts unread Posts in active Subscriptions only", async () => {
    const app = await start()
    const response = await app.inject({
        method: "GET",
        url: "/feed/unread-total?userId=u1",
        headers: { cookie: "session=valid" },
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true, unreadTotal: 2 })
    assert.equal(response.headers["cache-control"], "no-store")
    await app.close()
})

test("the unread total needs a session for the same user", async () => {
    const app = await start()
    const anonymous = await app.inject({
        method: "GET",
        url: "/feed/unread-total?userId=u1",
    })
    assert.equal(anonymous.statusCode, 401)
    const other = await app.inject({
        method: "GET",
        url: "/feed/unread-total?userId=u2",
        headers: { cookie: "session=valid" },
    })
    assert.equal(other.statusCode, 403)
    await app.close()
})
