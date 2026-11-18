import assert from "node:assert/strict"
import { test } from "node:test"
import { issueSession, SignInChallenge } from "./signIn.js"

const issuedAt = new Date("2026-11-18T12:00:00Z")
const after = (milliseconds: number) => new Date(issuedAt.getTime() + milliseconds)
const issue = () => SignInChallenge.issue({ id: "challenge", email: "ada@example.com", codeHash: "hash" }, issuedAt)

test("resending is allowed exactly one minute after issuance", () => {
    const challenge = issue()
    assert.equal(challenge.retryAfterSeconds(after(0)), 60)
    assert.equal(challenge.retryAfterSeconds(after(59_001)), 1)
    assert.equal(challenge.retryAfterSeconds(after(60_000)), 0)
})

test("a matching code can be consumed until the ten-minute expiry", () => {
    const challenge = issue()
    assert.equal(challenge.verify("123456", true, after(599_999)), "consume")
    assert.equal(challenge.verify("123456", true, after(600_000)), "reject")
})

test("only a well-formed wrong code records a failed attempt", () => {
    const challenge = issue()
    assert.equal(challenge.verify("123456", false, after(1)), "record-failed-attempt")
    assert.equal(challenge.verify("12", false, after(1)), "reject")
    assert.equal(challenge.verify("abcdef", true, after(1)), "reject")
})

test("restoring an exhausted or consumed challenge does not make it usable", () => {
    const state = issue().state
    const exhausted = new SignInChallenge({ ...state, attempts: 5 })
    const consumed = new SignInChallenge({ ...state, usedAt: after(1) })
    assert.equal(exhausted.verify("123456", true, after(2)), "reject")
    assert.equal(consumed.verify("123456", true, after(2)), "reject")
    assert.equal(exhausted.verify("111111", false, after(2)), "reject")
})

test("a restored challenge allows its fifth attempt", () => {
    const challenge = new SignInChallenge({ ...issue().state, attempts: 4 })
    assert.equal(challenge.verify("123456", true, after(1)), "consume")
    assert.equal(challenge.verify("111111", false, after(1)), "record-failed-attempt")
})

test("new sessions last thirty days", () => {
    const session = issueSession({ userId: "user", tokenHash: "hash" }, issuedAt)
    assert.equal(session.userId, "user")
    assert.equal(session.tokenHash, "hash")
    assert.equal(session.expiresAt.toISOString(), "2026-12-18T12:00:00.000Z")
})
