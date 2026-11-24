import assert from "node:assert/strict"
import { test } from "node:test"
import {
    serializerCompiler,
    validatorCompiler,
    type ZodTypeProvider,
} from "@fastify/type-provider-zod"
import Fastify from "fastify"
import * as contracts from "./index.js"

const at = "2026-11-23T12:00:00.000Z"
const settings = {
    timezone: null,
    channels: { email: true },
    digest: {
        enabled: false,
        frequency: "weekly" as const,
        weekday: 5,
        time: "12:00",
        email: false,
    },
}
const digest = {
    digestId: "d1",
    frequency: "daily" as const,
    periodStart: at,
    periodEnd: at,
    createdAt: at,
    postCount: 4,
}

/** Every contract with a valid example response. */
const examples = [
    [contracts.getSettingsContract, { ok: true, settings }],
    [contracts.updateTimezoneContract, { ok: true, settings }],
    [contracts.updateChannelsContract, { ok: true, settings }],
    [contracts.updateDigestSettingsContract, { ok: true, settings }],
    [
        contracts.listSubscriptionNotifyContract,
        {
            ok: true,
            subscriptions: [{ rssLink: "s", notify: true, email: false }],
        },
    ],
    [
        contracts.updateSubscriptionNotifyContract,
        { ok: true, subscription: { rssLink: "s", notify: true, email: true } },
    ],
    [contracts.disableAllNotifyContract, { ok: true, disabled: 2 }],
    [
        contracts.listNotificationsContract,
        {
            ok: true,
            nextCursor: null,
            notifications: [
                {
                    notificationId: "n1",
                    createdAt: at,
                    readAt: null,
                    type: "new_post",
                    post: { postId: "p", link: "https://e.com/p" },
                    source: { rssLink: "s", kind: "video" },
                },
                {
                    notificationId: "n2",
                    createdAt: at,
                    readAt: at,
                    type: "new_posts_burst",
                    source: { rssLink: "s", feedTitle: "Source" },
                    postCount: 5,
                },
                {
                    notificationId: "n3",
                    createdAt: at,
                    readAt: null,
                    type: "digest",
                    digest: {
                        digestId: "d1",
                        frequency: "daily",
                        periodStart: at,
                        periodEnd: at,
                        postCount: 4,
                        titles: ["a", "b", "c"],
                    },
                },
            ],
        },
    ],
    [
        contracts.getUnreadNotificationCountContract,
        { ok: true, unreadCount: 1 },
    ],
    [
        contracts.markNotificationReadContract,
        { ok: true, notificationId: "n1", readAt: at, unreadCount: 0 },
    ],
    [
        contracts.markAllNotificationsReadContract,
        { ok: true, marked: 3, unreadCount: 0 },
    ],
    [
        contracts.markPostNotificationReadContract,
        { ok: true, marked: 1, unreadCount: 2 },
    ],
    [
        contracts.listDigestsContract,
        { ok: true, digests: [digest], nextCursor: "c" },
    ],
    [
        contracts.getDigestContract,
        {
            ok: true,
            digest,
            unreadCount: 1,
            groups: [
                {
                    source: { rssLink: "s" },
                    posts: [
                        {
                            postId: "p",
                            rssLink: "s",
                            link: "l",
                            pubDate: at,
                            content: "",
                            contentSnippet: "",
                            read: false,
                        },
                    ],
                },
            ],
        },
    ],
    [contracts.getUnreadTotalContract, { ok: true, unreadTotal: 7 }],
    [
        contracts.previewUnsubscribeContract,
        { ok: true, purpose: "digest_email" },
    ],
    [
        contracts.applyUnsubscribeContract,
        { ok: true, purpose: "source_email", rssLink: "s", feedTitle: "S" },
    ],
    [contracts.oneClickUnsubscribeContract, { ok: true }],
] as const

async function app() {
    const server = Fastify({
        logger: false,
    }).withTypeProvider<ZodTypeProvider>()
    server.setValidatorCompiler(validatorCompiler)
    server.setSerializerCompiler(serializerCompiler)
    for (const [contract, example] of examples)
        server.route({ ...contract, handler: async () => example } as never)
    await server.ready()
    return server
}

test("every exported contract has an example and a unique route", () => {
    const exported = Object.entries(contracts).filter(([name]) =>
        name.endsWith("Contract"),
    )
    assert.equal(exported.length, examples.length)
    const routes = examples.map(([c]) => `${c.method} ${c.url}`)
    assert.equal(new Set(routes).size, routes.length)
})

test("contracts register in Fastify and serialize their example responses", async () => {
    const server = await app()
    try {
        const cases: [string, string, unknown?][] = [
            ["GET", "/settings"],
            ["PUT", "/settings/timezone", { timezone: "Europe/Berlin" }],
            ["PUT", "/settings/channels", { email: false }],
            ["PATCH", "/settings/digest", { time: "08:30" }],
            ["GET", "/settings/subscriptions"],
            [
                "PATCH",
                "/settings/subscriptions/notify",
                { rssLink: "s", notify: true },
            ],
            ["POST", "/settings/subscriptions/notify/disable-all"],
            ["GET", "/notifications?limit=5&cursor=abc"],
            ["GET", "/notifications/unread-count"],
            ["POST", "/notifications/n1/read"],
            ["POST", "/notifications/read-all"],
            ["POST", "/notifications/read-by-post", { postId: "p1" }],
            ["GET", "/digests"],
            ["GET", "/digests/d1"],
            ["GET", "/feed/unread-total?userId=u"],
            ["GET", "/unsubscribe?token=t"],
            ["POST", "/unsubscribe", { token: "t" }],
            ["POST", "/unsubscribe/one-click?token=t"],
        ]
        for (const [method, url, payload] of cases) {
            const response = await server.inject({
                method: method as never,
                url,
                ...(payload ? { payload: payload as object } : {}),
            })
            assert.equal(
                response.statusCode,
                200,
                `${method} ${url}: ${response.body}`,
            )
        }
    } finally {
        await server.close()
    }
})

test("contracts reject invalid input", async () => {
    const server = await app()
    try {
        const cases: [string, string, unknown?][] = [
            ["PATCH", "/settings/digest", {}],
            ["PATCH", "/settings/digest", { time: "25:00" }],
            ["PATCH", "/settings/digest", { weekday: 0 }],
            ["PATCH", "/settings/digest", { frequency: "monthly" }],
            ["PUT", "/settings/timezone", { timezone: "" }],
            ["PATCH", "/settings/subscriptions/notify", { rssLink: "s" }],
            ["GET", "/notifications?limit=0"],
            ["GET", "/notifications?limit=101"],
            ["GET", "/digests?limit=x"],
            ["GET", "/unsubscribe"],
            ["POST", "/unsubscribe", {}],
        ]
        for (const [method, url, payload] of cases) {
            const response = await server.inject({
                method: method as never,
                url,
                ...(payload ? { payload: payload as object } : {}),
            })
            assert.equal(response.statusCode, 400, `${method} ${url}`)
        }
    } finally {
        await server.close()
    }
})

test("burst notifications need more than three Posts and Digest previews at most three titles", () => {
    const base = { notificationId: "n", createdAt: at, readAt: null }
    assert.equal(
        contracts.notificationItem.safeParse({
            ...base,
            type: "new_posts_burst",
            source: { rssLink: "s" },
            postCount: 3,
        }).success,
        false,
    )
    assert.equal(
        contracts.notificationItem.safeParse({
            ...base,
            type: "digest",
            digest: { ...digest, titles: ["a", "b", "c", "d"] },
        }).success,
        false,
    )
})
