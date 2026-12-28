import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import type { AuthDeps } from "../application/auth/authDeps.js"
import { readSessionUserId } from "../application/auth/readSession.js"
import { hashSecret } from "../application/auth/secrets.js"
import { User } from "../domain/users/user.js"
import { PostgresSessionRepository } from "../infrastructure/auth/postgresSessionRepository.js"
import { PostgresSearchSettingsRepository } from "../infrastructure/search/postgresSearchSettingsRepository.js"
import { PostgresUserPostRepository } from "../infrastructure/userPosts/postgresUserPostRepository.js"
import { PostgresUserRepository } from "../infrastructure/users/postgresUserRepository.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { testStorage } from "../test/support/testStorage.js"
import { postgresTestDatabase } from "../test/support/postgresTestDatabase.js"
import { authRoutes, SESSION_COOKIE } from "./auth.js"
import { feedRoutes } from "./feed.js"
import { featuresOff } from "../test/support/featuresOff.js"

const queries: string[] = []
const { connect, skip } = postgresTestDatabase((query) => queries.push(query))

test(
    "protected routes resolve an active session in one query and enforce its user",
    { skip },
    async (t) => {
        const { handle } = await connect()
        const now = new Date("2026-11-24T12:00:00Z")
        const sessions = new PostgresSessionRepository(handle)
        const users = new PostgresUserRepository(handle)
        const id = randomUUID()
        const email = `${id}@example.test`
        await users.save(new User({ id, email, createdAt: now }))

        const auth: AuthDeps = {
            ...(await testStorage()),
            users,
            sessions,
            now: () => now,
            sessionSecret: "test-only session lookup secret",
            mailer: { async sendSignInCode() {} },
        }

        const token = randomUUID()
        const expired = randomUUID()
        await sessions.insert({
            tokenHash: hashSecret(auth.sessionSecret, token),
            userId: id,
            expiresAt: new Date(+now + 60_000),
        })
        await sessions.insert({
            tokenHash: hashSecret(auth.sessionSecret, expired),
            userId: id,
            expiresAt: now,
        })

        const app = await createRouteTestApp(
            t,
            authRoutes({
                auth,
                secureCookie: false,
                search: {
                    enabled: true,
                    settings: new PostgresSearchSettingsRepository(handle),
                },
            }),
            feedRoutes(
                {
                    ...featuresOff,
                    now: () => now,
                    ...(await testStorage()),
                    userPosts: new PostgresUserPostRepository(handle),
                    feeds: {
                        async fetch() {
                            throw new Error("Unexpected feed fetch")
                        },
                    },
                    sourceLinks: { resolve: async (link) => link },
                },
                (cookie) => readSessionUserId(cookie, auth),
            ),
        )
        const headers = (cookie: string) => ({
            cookie: `${SESSION_COOKIE}=${cookie}`,
        })
        const unread = (userId: string, cookie?: string) =>
            app.inject({
                method: "GET",
                url: `/feed/unread-total?userId=${userId}`,
                headers: cookie ? headers(cookie) : {},
            })

        queries.length = 0
        const signedIn = await unread(id, token)
        assert.equal(signedIn.statusCode, 200)
        assert.deepEqual(signedIn.json(), { ok: true, unreadTotal: 0 })
        assert.equal(signedIn.headers["cache-control"], "no-store")
        assert.equal(queries.length, 2) // Session lookup and the unread count.
        assert.match(queries[0]!, /from "sessions"/)
        assert.doesNotMatch(queries[0]!, /"users"/)

        queries.length = 0
        const me = await app.inject({
            method: "GET",
            url: "/auth/me",
            headers: headers(token),
        })
        assert.equal(me.statusCode, 200)
        assert.deepEqual(me.json(), {
            id,
            email,
            searchEnabled: true,
            searchText: true,
        })
        assert.equal(queries.length, 2) // Session lookup and the search setting.

        queries.length = 0
        const otherUser = randomUUID()
        assert.equal((await unread(otherUser, token)).statusCode, 403)
        const wrongOwner = await app.inject({
            method: "POST",
            url: "/feed/items/read",
            headers: headers(token),
            payload: { userId: otherUser, postId: randomUUID() },
        })
        assert.equal(wrongOwner.statusCode, 403)
        assert.equal(queries.length, 2) // Both stop after authenticating the session.

        queries.length = 0
        assert.equal((await unread(id)).statusCode, 401)
        assert.equal(queries.length, 0)
        for (const invalid of [`${token}-modified`, expired]) {
            queries.length = 0
            assert.equal((await unread(id, invalid)).statusCode, 401)
            assert.equal(queries.length, 1)
        }

        assert.equal(
            (
                await app.inject({
                    method: "POST",
                    url: "/auth/sign-out",
                    headers: headers(token),
                })
            ).statusCode,
            200,
        )
        queries.length = 0
        assert.equal((await unread(id, token)).statusCode, 401)
        assert.equal(queries.length, 1)
    },
)
