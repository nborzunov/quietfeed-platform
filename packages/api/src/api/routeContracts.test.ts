import assert from "node:assert/strict"
import { test } from "node:test"
import type { RouteOptions } from "fastify"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { accountRoutes } from "./account.js"
import { authRoutes } from "./auth.js"
import { routeContracts } from "./contracts/registry.js"
import { digestRoutes } from "./digests.js"
import { feedRoutes } from "./feed.js"
import { importRoutes } from "./imports.js"
import { muteRuleRoutes } from "./muteRules.js"
import { notificationRoutes } from "./notifications.js"
import { pushRoutes } from "./push.js"
import { searchRoutes } from "./search.js"
import { settingsRoutes } from "./settings.js"
import { shortcutRoutes } from "./shortcuts.js"
import { topicRoutes } from "./topics.js"
import { unsubscribeRoutes } from "./unsubscribe.js"

/*
 * The client's types and the browser tests' mocks are compared with the shared
 * contracts, so a route that declares its own schema is compared with nothing.
 * `/events` is a stream, not JSON: `eventsProtocol.ts` describes it.
 */

test("every route the web app calls uses a shared contract, and every contract has a route", async (t) => {
    const routes: RouteOptions[] = []
    /** Routes only read their dependencies when a request arrives. */
    const unused = {} as never
    const sessionUserId = async () => undefined
    const options = { deps: unused, sessionUserId }

    await createRouteTestApp(t, async (app) => {
        app.addHook("onRoute", (route) => {
            if (route.method !== "HEAD") routes.push(route)
        })
        await app.register(
            authRoutes({ auth: unused, secureCookie: false, search: unused }),
        )
        await app.register(feedRoutes({} as never, sessionUserId))
        await app.register(
            accountRoutes({
                deps: unused,
                sessionUser: async () => null,
                secureCookie: false,
            }),
        )
        await app.register(digestRoutes(options))
        await app.register(
            importRoutes({
                deps: { importLimits: { maxBytes: 1, maxFeeds: 1 } } as never,
                sessionUserId,
            }),
        )
        await app.register(muteRuleRoutes(options))
        await app.register(notificationRoutes(options))
        await app.register(searchRoutes(options))
        await app.register(pushRoutes({ ...options, publicKey: null }))
        await app.register(settingsRoutes({ ...options, pushAvailable: true }))
        await app.register(shortcutRoutes(options))
        await app.register(topicRoutes(options))
        await app.register(unsubscribeRoutes(unused))
    })

    const name = (route: { method: unknown; url: string }) =>
        `${String(route.method)} ${route.url}`

    assert.deepEqual(
        routes
            .filter((route) =>
                routeContracts.every(
                    (contract) => contract.schema !== route.schema,
                ),
            )
            .map(name),
        [],
        "routes with their own schema",
    )
    assert.deepEqual(routes.map(name).sort(), routeContracts.map(name).sort())
})
