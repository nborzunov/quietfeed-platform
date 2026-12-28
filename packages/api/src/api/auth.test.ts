import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import type { FastifyInstance, LightMyRequestResponse } from "fastify"
import type { AuthDeps } from "../application/auth/authDeps.js"
import { InvalidEmail } from "../domain/users/user.js"
import { authRoutes } from "./auth.js"
import { domainFailure } from "./errors.js"
import { testPushDevice } from "../test/support/testPushDevice.js"
import { testStorage } from "../test/support/testStorage.js"

const SECRET = "test-session-secret-at-least-32-chars"
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60

type Harness = {
    app: FastifyInstance
    sent: { email: string; code: string }[]
    attemptedDelivery: { email: string; code: string }[]
    setNow: (date: Date) => void
    now: () => Date
    setFailMail: (value: boolean) => void
    pushDevices: AuthTestStorage["pushDevices"]
}

type AuthTestStorage = Awaited<ReturnType<typeof testStorage>>

async function start(t: TestContext, secureCookie = false): Promise<Harness> {
    const sent: { email: string; code: string }[] = []
    const attemptedDelivery: { email: string; code: string }[] = []
    let current = new Date("2026-11-08T16:00:00.000Z")
    let failMail = false

    const storage = await testStorage()
    const auth: AuthDeps = {
        ...storage,
        mailer: {
            async sendSignInCode(email, code) {
                attemptedDelivery.push({ email, code })
                if (failMail) throw new Error("mail down")
                sent.push({ email, code })
            },
        },
        sessionSecret: SECRET,
        now: () => current,
    }

    const app = await createRouteTestApp(
        t,
        authRoutes({
            auth,
            secureCookie,
            rateLimitMax: 1000,
            search: { enabled: true, settings: storage.searchSettings },
        }),
    )

    return {
        app,
        sent,
        attemptedDelivery,
        setNow(date) {
            current = date
        },
        now: () => current,
        setFailMail(value) {
            failMail = value
        },
        pushDevices: storage.pushDevices,
    }
}

function setCookie(response: LightMyRequestResponse): string {
    const header = response.headers["set-cookie"]
    if (Array.isArray(header)) return header.join("\n")
    return header ?? ""
}

function sessionToken(response: LightMyRequestResponse): string | undefined {
    const match = setCookie(response).match(/session=([^;]*)/)
    if (!match || match[1] === "") return undefined
    return decodeURIComponent(match[1])
}

function latestCode(harness: Harness, email: string): string {
    const normalized = email.trim().toLowerCase()
    for (let index = harness.sent.length - 1; index >= 0; index -= 1) {
        const message = harness.sent[index]
        if (message?.email === normalized) return message.code
    }
    throw new Error(`no code for ${normalized}`)
}

async function requestCode(app: FastifyInstance, email: string) {
    return app.inject({
        method: "POST",
        url: "/auth/sign-in/request",
        payload: { email },
    })
}

async function verifyCode(app: FastifyInstance, email: string, code: string) {
    return app.inject({
        method: "POST",
        url: "/auth/sign-in/verify",
        payload: { email, code },
    })
}

async function me(app: FastifyInstance, token?: string) {
    return app.inject({
        method: "GET",
        url: "/auth/me",
        headers: token ? { cookie: `session=${token}` } : {},
    })
}

test("a malformed email is rejected", async (t) => {
    const { app, sent } = await start(t)
    const response = await requestCode(app, "not-an-email")
    assert.equal(response.statusCode, 400)
    assert.equal(sent.length, 0)
})

test("an invalid email answers the same failure as everywhere else", async (t) => {
    const { app } = await start(t)
    const expected = domainFailure(new InvalidEmail())
    for (const response of [
        await requestCode(app, "not-an-email"),
        await verifyCode(app, "not-an-email", "123456"),
    ]) {
        assert.equal(response.statusCode, expected?.status)
        assert.deepEqual(response.json(), expected?.body)
    }
})

test("a six-digit sign-in code is emailed to the normalized address and hidden from the response", async (t) => {
    const harness = await start(t)
    const response = await requestCode(harness.app, " Ada@Example.com ")
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true })
    assert.equal(harness.sent.at(-1)?.email, "ada@example.com")
    const code = latestCode(harness, "ada@example.com")
    assert.match(code, /^\d{6}$/)
    assert.equal(JSON.stringify(response.json()).includes(code), false)
})

test("a code cannot be requested again within a minute", async (t) => {
    const harness = await start(t)
    await requestCode(harness.app, "ada@example.com")
    const issued = harness.now()
    harness.setNow(new Date(issued.getTime() + 59_000))
    const early = await requestCode(harness.app, "ada@example.com")
    assert.equal(early.statusCode, 429)
    harness.setNow(new Date(issued.getTime() + 60_000))
    const again = await requestCode(harness.app, "ada@example.com")
    assert.equal(again.statusCode, 200)
    const oldCode = harness.sent[0]?.code ?? ""
    const reused = await verifyCode(harness.app, "ada@example.com", oldCode)
    assert.equal(reused.statusCode, 401)
    const verified = await verifyCode(
        harness.app,
        "ada@example.com",
        latestCode(harness, "ada@example.com"),
    )
    assert.equal(verified.statusCode, 200)
})

test("a failed email does not leave a usable code", async (t) => {
    const harness = await start(t)
    harness.setFailMail(true)
    const response = await requestCode(harness.app, "ada@example.com")
    assert.equal(response.statusCode, 502)
    assert.equal(harness.sent.length, 0)
    const attempted = harness.attemptedDelivery[0]
    assert.ok(attempted)
    const unusable = await verifyCode(
        harness.app,
        attempted.email,
        attempted.code,
    )
    assert.equal(unusable.statusCode, 401)
    assert.equal(sessionToken(unusable), undefined)
    harness.setFailMail(false)
    const retried = await requestCode(harness.app, "ada@example.com")
    assert.equal(retried.statusCode, 200)
    const verified = await verifyCode(
        harness.app,
        "ada@example.com",
        latestCode(harness, "ada@example.com"),
    )
    assert.equal(verified.statusCode, 200)
})

test("a wrong code is rejected and does not open a session", async (t) => {
    const harness = await start(t)
    const { app } = harness
    await requestCode(app, "ada@example.com")
    const code = latestCode(harness, "ada@example.com")
    const wrong = code === "000000" ? "000001" : "000000"
    const response = await verifyCode(app, "ada@example.com", wrong)
    assert.equal(response.statusCode, 401)
    assert.equal(sessionToken(response), undefined)
    const who = await me(app)
    assert.equal(who.statusCode, 401)
})

test("five wrong attempts discard the code", async (t) => {
    const harness = await start(t)
    await requestCode(harness.app, "ada@example.com")
    const code = latestCode(harness, "ada@example.com")
    const malformed = await verifyCode(harness.app, "ada@example.com", "12")
    assert.equal(malformed.statusCode, 401)
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const wrong = await verifyCode(
            harness.app,
            "ada@example.com",
            code === "111111" ? "111112" : "111111",
        )
        assert.equal(wrong.statusCode, 401)
    }
    const discarded = await verifyCode(harness.app, "ada@example.com", code)
    assert.equal(discarded.statusCode, 401)
})

test("a malformed code does not spend an attempt", async (t) => {
    const harness = await start(t)
    await requestCode(harness.app, "ada@example.com")
    const code = latestCode(harness, "ada@example.com")
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const malformed = await verifyCode(harness.app, "ada@example.com", "12")
        assert.equal(malformed.statusCode, 401)
    }
    const verified = await verifyCode(harness.app, "ada@example.com", code)
    assert.equal(verified.statusCode, 200)
})

test("an expired code is rejected", async (t) => {
    const harness = await start(t)
    await requestCode(harness.app, "ada@example.com")
    const code = latestCode(harness, "ada@example.com")
    harness.setNow(new Date(harness.now().getTime() + 10 * 60 * 1000))
    const response = await verifyCode(harness.app, "ada@example.com", code)
    assert.equal(response.statusCode, 401)
})

test("verifying a code sets an httpOnly session cookie and hides the token", async (t) => {
    const harness = await start(t)
    await requestCode(harness.app, "Ada@Example.com")
    const code = latestCode(harness, "ada@example.com")
    const verified = await verifyCode(harness.app, "Ada@Example.com", code)
    assert.equal(verified.statusCode, 200)
    const token = sessionToken(verified)
    assert.ok(token)
    const header = setCookie(verified)
    assert.match(header, /HttpOnly/i)
    assert.match(header, /SameSite=Strict/)
    assert.match(header, new RegExp(`Max-Age=${SESSION_MAX_AGE_SECONDS}`))
    assert.equal(/Secure/i.test(header), false)
    const body = verified.json()
    assert.equal(body.email, "ada@example.com")
    assert.equal(typeof body.id, "string")
    assert.equal("token" in body, false)
    assert.equal(JSON.stringify(body).includes(token), false)
    const who = await me(harness.app, token)
    assert.equal(who.statusCode, 200)
    assert.equal(who.json().email, "ada@example.com")
    assert.equal(who.json().id, body.id)
})

test("a secure deployment marks the cookie Secure", async (t) => {
    const harness = await start(t, true)
    await requestCode(harness.app, "ada@example.com")
    const verified = await verifyCode(
        harness.app,
        "ada@example.com",
        latestCode(harness, "ada@example.com"),
    )
    assert.match(setCookie(verified), /Secure/i)
})

test("a used code cannot be reused", async (t) => {
    const harness = await start(t)
    await requestCode(harness.app, "ada@example.com")
    const code = latestCode(harness, "ada@example.com")
    const verified = await verifyCode(harness.app, "ada@example.com", code)
    assert.equal(verified.statusCode, 200)
    const reused = await verifyCode(harness.app, "ada@example.com", code)
    assert.equal(reused.statusCode, 401)
})

test("the same email returns the same user", async (t) => {
    const harness = await start(t)
    await requestCode(harness.app, "ada@example.com")
    const first = await verifyCode(
        harness.app,
        "ada@example.com",
        latestCode(harness, "ada@example.com"),
    )
    harness.setNow(new Date(harness.now().getTime() + 60_000))
    await requestCode(harness.app, "ada@example.com")
    const second = await verifyCode(
        harness.app,
        "ada@example.com",
        latestCode(harness, "ada@example.com"),
    )
    assert.equal(second.json().id, first.json().id)
})

test("a session older than thirty days is rejected", async (t) => {
    const harness = await start(t)
    const issued = harness.now()
    await requestCode(harness.app, "ada@example.com")
    const verified = await verifyCode(
        harness.app,
        "ada@example.com",
        latestCode(harness, "ada@example.com"),
    )
    const token = sessionToken(verified)
    harness.setNow(
        new Date(issued.getTime() + SESSION_MAX_AGE_SECONDS * 1000 - 1000),
    )
    assert.equal((await me(harness.app, token)).statusCode, 200)
    harness.setNow(new Date(issued.getTime() + SESSION_MAX_AGE_SECONDS * 1000))
    assert.equal((await me(harness.app, token)).statusCode, 401)
})

test("sign out revokes only this browser", async (t) => {
    const harness = await start(t)
    await requestCode(harness.app, "ada@example.com")
    const phone = await verifyCode(
        harness.app,
        "ada@example.com",
        latestCode(harness, "ada@example.com"),
    )
    const phoneToken = sessionToken(phone)
    harness.setNow(new Date(harness.now().getTime() + 60_000))
    await requestCode(harness.app, "ada@example.com")
    const laptop = await verifyCode(
        harness.app,
        "ada@example.com",
        latestCode(harness, "ada@example.com"),
    )
    const laptopToken = sessionToken(laptop)
    const signedOut = await harness.app.inject({
        method: "POST",
        url: "/auth/sign-out",
        headers: { cookie: `session=${phoneToken}` },
    })
    assert.equal(signedOut.statusCode, 200)
    assert.match(setCookie(signedOut), /Max-Age=0/)
    assert.equal((await me(harness.app, phoneToken)).statusCode, 401)
    assert.equal((await me(harness.app, laptopToken)).statusCode, 200)
})

test("sign out stops this browser's push notifications and no other's", async (t) => {
    const harness = await start(t)
    const { app, pushDevices } = harness
    await requestCode(app, "ada@example.com")
    const verified = await verifyCode(
        app,
        "ada@example.com",
        latestCode(harness, "ada@example.com"),
    )
    const userId = verified.json<{ id: string }>().id
    const [phone, laptop, old] = ["phone", "laptop", "old"].map((id) =>
        testPushDevice({ id, userId }),
    )
    for (const device of [phone!, laptop!, old!]) await pushDevices.save(device)
    const left = async () =>
        (await pushDevices.listByUser(userId)).map(({ id }) => id).sort()
    const signOut = async (pushEndpoint: string, token?: string) => {
        const response = await app.inject({
            method: "POST",
            url: "/auth/sign-out",
            headers: token ? { cookie: `session=${token}` } : {},
            payload: { pushEndpoint },
        })
        assert.equal(response.statusCode, 200)
    }
    await signOut(phone!.endpoint, sessionToken(verified))
    assert.deepEqual(await left(), ["laptop", "old"])
    // The session may be over before the reader signs out.
    await signOut(old!.endpoint)
    assert.deepEqual(await left(), ["laptop"])
})
