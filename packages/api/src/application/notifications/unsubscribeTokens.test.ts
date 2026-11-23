import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidUnsubscribeToken } from "../../domain/notifications/unsubscribeToken.js"
import { unsubscribeTokens } from "./unsubscribeTokens.js"

const secret = "s".repeat(32)
const at = new Date("2026-11-23T12:00:00.000Z")

test("unsubscribe tokens round-trip their single purpose", () => {
    const tokens = unsubscribeTokens(secret)
    const source = tokens.sign(
        { purpose: "source_email", userId: "u1", rssLink: "https://e.com/f" },
        at,
    )
    assert.deepEqual(tokens.verify(source), {
        purpose: "source_email",
        userId: "u1",
        rssLink: "https://e.com/f",
        issuedAt: at,
    })
    const digest = tokens.sign({ purpose: "digest_email", userId: "u1" }, at)
    assert.deepEqual(tokens.verify(digest), {
        purpose: "digest_email",
        userId: "u1",
        issuedAt: at,
    })
})

test("tampered, foreign and malformed unsubscribe tokens are rejected", () => {
    const tokens = unsubscribeTokens(secret)
    const token = tokens.sign({ purpose: "digest_email", userId: "u1" }, at)
    const [body, signature] = token.split(".")
    const forged = Buffer.from(
        JSON.stringify({ v: 1, p: "digest_email", u: "u2", iat: 1 }),
    ).toString("base64url")
    for (const bad of [
        `${forged}.${signature}`,
        `${body}.${signature!.slice(0, -1)}0`,
        `${body}`,
        `${body}.${signature}.x`,
        "",
        unsubscribeTokens("t".repeat(32)).sign(
            { purpose: "digest_email", userId: "u1" },
            at,
        ),
    ])
        assert.throws(() => tokens.verify(bad), InvalidUnsubscribeToken, bad)
})
