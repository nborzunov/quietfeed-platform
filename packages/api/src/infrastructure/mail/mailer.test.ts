import assert from "node:assert/strict"
import { test } from "node:test"
import { createMailer } from "./mailer.js"

const resendConfig = {
    RESEND_API_KEY: "test-key",
    MAIL_FROM: "Media Crawler <mail@example.com>",
}

test("local development prints the code and does not call Resend", async () => {
    const lines: string[] = []
    const calls: string[] = []
    const mailer = createMailer({ ...resendConfig, NODE_ENV: "development" }, { info: (message) => lines.push(message) })
    await withFetch(calls, async () => {
        await mailer.sendSignInCode("ada@example.com", "123456")
    })
    assert.deepEqual(lines, ["sign-in code for ada@example.com: 123456"])
    assert.deepEqual(calls, [])
})

test("production sends the code with Resend and does not print it", async () => {
    const lines: string[] = []
    const calls: string[] = []
    const mailer = createMailer({ ...resendConfig, NODE_ENV: "production" }, { info: (message) => lines.push(message) })
    await withFetch(calls, async () => {
        await mailer.sendSignInCode("ada@example.com", "123456")
    })
    assert.deepEqual(lines, [])
    assert.deepEqual(calls, ["https://api.resend.com/emails"])
})

async function withFetch(calls: string[], work: () => Promise<void>) {
    const original = globalThis.fetch
    globalThis.fetch = async (input) => {
        calls.push(String(input))
        return new Response(null, { status: 200 })
    }
    try {
        await work()
    } finally {
        globalThis.fetch = original
    }
}
