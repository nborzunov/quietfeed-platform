import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { Source } from "../domain/sources/source.js"
import { Subscription } from "../domain/subscriptions/subscription.js"
import { User } from "../domain/users/user.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { memoryRepositories } from "../test/support/memoryRepositories.js"
import type { TopicTreeView } from "./contracts/index.js"
import { topicRoutes } from "./topics.js"

const now = new Date("2026-11-29T12:00:00.000Z")
const user = new User({ id: "u1", email: "reader@example.com", createdAt: now })
const signedIn = { cookie: "session=valid" }
const a = "https://example.com/a.xml"
const b = "https://example.com/b.xml"

async function start(t: TestContext) {
    const repositories = memoryRepositories({
        users: [user],
        sources: [a, b].map(
            (rssLink) => new Source({ rssLink, lastFetchAt: now }),
        ),
        subscriptions: [a, b].map(
            (rssLink) => new Subscription({ userId: user.id, rssLink }),
        ),
    })
    let next = 0
    const app = await createRouteTestApp(
        t,
        topicRoutes({
            deps: {
                topics: repositories.topics,
                transaction: repositories.transaction,
                newTopicId: () => `t${++next}`,
            },
            sessionUserId: async (token) =>
                token === "valid" ? user.id : undefined,
        }),
    )
    return { app, repositories }
}

type App = Awaited<ReturnType<typeof start>>["app"]

async function call(
    app: App,
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    payload?: object,
) {
    const response = await app.inject({
        method,
        url,
        payload,
        headers: signedIn,
    })
    return response
}

async function tree(
    app: App,
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    payload?: object,
): Promise<TopicTreeView> {
    const response = await call(app, method, url, payload)
    assert.equal(response.statusCode, 200, response.body)
    return response.json().tree
}

const placeOf = (view: TopicTreeView, rssLink: string) =>
    view.subscriptions.find((place) => place.rssLink === rssLink)?.topicId

test("every Topic route requires a session", async (t) => {
    const { app } = await start(t)
    for (const [method, url, payload] of [
        ["GET", "/topics"],
        ["POST", "/topics", { name: "Tech", parentId: null }],
        ["PATCH", "/topics/t1", { name: "News" }],
        ["POST", "/topics/t1/move", { parentId: null }],
        ["POST", "/topics/subscriptions/move", { rssLink: a, parentId: null }],
        ["DELETE", "/topics/t1"],
        [
            "PUT",
            "/topics",
            {
                revision: "0".repeat(64),
                topics: [],
                subscriptions: [],
                deletedTopicIds: [],
            },
        ],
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

test("a new account has no Topics and every Subscription at the root", async (t) => {
    const { app } = await start(t)
    const view = await tree(app, "GET", "/topics")
    assert.deepEqual(view.topics, [])
    assert.deepEqual(
        view.subscriptions.map((place) => [place.rssLink, place.topicId]),
        [
            [a, null],
            [b, null],
        ],
    )
})

test("Topics are created, renamed, nested and hold Subscriptions", async (t) => {
    const { app } = await start(t)
    await tree(app, "POST", "/topics", { name: " Tech ", parentId: null })
    await tree(app, "POST", "/topics", { name: "Code", parentId: "t1" })
    await tree(app, "PATCH", "/topics/t2", { name: "Programming" })
    await tree(app, "POST", "/topics/subscriptions/move", {
        rssLink: a,
        parentId: "t2",
    })
    const view = await tree(app, "GET", "/topics")
    assert.deepEqual(
        view.topics.map(({ id, parentId, name }) => [id, parentId, name]),
        [
            ["t1", null, "Tech"],
            ["t2", "t1", "Programming"],
        ],
    )
    assert.equal(placeOf(view, a), "t2")
    assert.equal(placeOf(view, b), null)
})

test("deleting a Topic moves its contents up one level and keeps every Subscription", async (t) => {
    const { app, repositories } = await start(t)
    await tree(app, "POST", "/topics", { name: "Tech", parentId: null })
    await tree(app, "POST", "/topics", { name: "Code", parentId: "t1" })
    await tree(app, "POST", "/topics/subscriptions/move", {
        rssLink: a,
        parentId: "t1",
    })
    const view = await tree(app, "DELETE", "/topics/t1")
    assert.deepEqual(
        view.topics.map(({ id, parentId }) => [id, parentId]),
        [["t2", null]],
    )
    assert.equal(placeOf(view, a), null)
    const active = await repositories.subscriptions.listByUser(user.id)
    assert.equal(active.length, 2)
})

test("a structure is saved as a whole: new, moved and deleted Topics in one step", async (t) => {
    const { app } = await start(t)
    const before = await tree(app, "POST", "/topics", {
        name: "Old",
        parentId: null,
    })
    const view = await tree(app, "PUT", "/topics", {
        revision: before.revision,
        topics: [
            { id: "draft-1", parentId: null, name: "News" },
            { id: "draft-2", parentId: "draft-1", name: "World" },
        ],
        subscriptions: [
            { rssLink: b, topicId: "draft-2" },
            { rssLink: a, topicId: null },
        ],
        deletedTopicIds: ["t1"],
    })
    assert.deepEqual(
        view.topics.map(({ id, parentId, name }) => [id, parentId, name]),
        [
            ["t2", null, "News"],
            ["t3", "t2", "World"],
        ],
    )
    assert.equal(placeOf(view, b), "t3")
    assert.equal(placeOf(view, a), null)
})

test("a stale structure cannot recreate a Topic deleted in another tab", async (t) => {
    const { app } = await start(t)
    const before = await tree(app, "POST", "/topics", {
        name: "Old",
        parentId: null,
    })
    const after = await tree(app, "DELETE", "/topics/t1")
    const stale = await call(app, "PUT", "/topics", {
        revision: before.revision,
        topics: before.topics,
        subscriptions: before.subscriptions,
        deletedTopicIds: [],
    })
    assert.equal(stale.statusCode, 409)
    assert.equal(stale.json().error, "stale-topic-structure")
    assert.deepEqual(await tree(app, "GET", "/topics"), after)
})

test("a Subscription can create and move into its Topic in one change", async (t) => {
    const { app } = await start(t)
    await tree(app, "POST", "/topics", { name: "Other", parentId: null })
    const created = await tree(app, "POST", "/topics", {
        name: "Tech",
        parentId: null,
        rssLink: a,
    })
    assert.equal(placeOf(created, a), "t2")
    const notSubscribed = await call(app, "POST", "/topics", {
        name: "Unplaced",
        parentId: null,
        rssLink: "https://other.test/feed",
    })
    assert.equal(notSubscribed.statusCode, 400)
    assert.equal(notSubscribed.json().error, "not-subscribed")
    assert.equal((await tree(app, "GET", "/topics")).revision, created.revision)
})

test("impossible changes are refused with their reason", async (t) => {
    const { app } = await start(t)
    await tree(app, "POST", "/topics", { name: "Tech", parentId: null })
    await tree(app, "POST", "/topics", { name: "Code", parentId: "t1" })
    for (const [method, url, payload, status, error] of [
        [
            "POST",
            "/topics",
            { name: "   ", parentId: null },
            400,
            "invalid-topic",
        ],
        [
            "PATCH",
            "/topics/t1",
            { name: "x".repeat(201) },
            400,
            "invalid-topic",
        ],
        ["POST", "/topics/t1/move", { parentId: "t2" }, 400, "invalid-topic"],
        ["PATCH", "/topics/nope", { name: "News" }, 404, "topic-not-found"],
        ["DELETE", "/topics/nope", undefined, 404, "topic-not-found"],
        [
            "POST",
            "/topics/subscriptions/move",
            { rssLink: "https://example.com/other.xml", parentId: null },
            400,
            "not-subscribed",
        ],
    ] as const) {
        const response = await call(app, method, url, payload)
        assert.equal(response.statusCode, status, `${method} ${url}`)
        assert.equal(response.json().error, error, `${method} ${url}`)
    }
})
