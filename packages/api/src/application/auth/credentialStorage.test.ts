import assert from "node:assert/strict"
import { test } from "node:test"
import type { Session } from "../../domain/auth/sessionRepository.js"
import type { SignInCode } from "../../domain/auth/signInCodeRepository.js"
import { replacing, testStorage } from "../../test/support/testStorage.js"
import type { AuthDeps } from "./authDeps.js"
import { readSession } from "./readSession.js"
import { requestSignInCode } from "./requestSignInCode.js"
import { verifySignInCode } from "./verifySignInCode.js"

test("credential persistence receives verifiers rather than emailed codes or browser tokens", async () => {
    const repositories = await testStorage()
    const storedCodes: SignInCode[] = []
    const storedSessions: Session[] = []
    const delivered: string[] = []
    const deps: AuthDeps = {
        ...repositories,
        signInCodes: replacing(repositories.signInCodes, {
            async insert(code) {
                storedCodes.push(code)
                await repositories.signInCodes.insert(code)
            },
        }),
        sessions: replacing(repositories.sessions, {
            async insert(session) {
                storedSessions.push(session)
                await repositories.sessions.insert(session)
            },
        }),
        mailer: {
            async sendSignInCode(_email, code) {
                delivered.push(code)
            },
        },
        sessionSecret: "test-secret-long-enough-to-sign-session-tokens",
        now: () => new Date("2026-11-08T16:00:00Z"),
    }

    assert.deepEqual(await requestSignInCode("ada@example.com", deps), {
        ok: true,
    })
    const code = delivered[0]
    assert.ok(code)
    const pending = storedCodes[0]
    assert.ok(pending)
    assert.ok(pending.codeHash)
    assert.notEqual(pending.codeHash, code)
    assert.equal(Object.values(pending).includes(code), false)

    const verified = await verifySignInCode(
        { email: "ada@example.com", code },
        deps,
    )
    assert.ok("token" in verified)
    const session = storedSessions[0]
    assert.ok(session)
    assert.ok(session.tokenHash)
    assert.notEqual(session.tokenHash, verified.token)
    assert.equal(Object.values(session).includes(verified.token), false)
    assert.equal((await readSession(verified.token, deps))?.id, verified.id)
    assert.equal(await readSession(`${verified.token}-modified`, deps), null)
})
