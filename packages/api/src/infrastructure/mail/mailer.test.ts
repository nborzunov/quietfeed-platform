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
    const mailer = createMailer(
        { ...resendConfig, NODE_ENV: "development" },
        { info: (message) => lines.push(message) },
    )
    await withFetch(calls, async () => {
        await mailer.sendSignInCode("ada@example.com", "123456")
    })
    assert.deepEqual(lines, ["sign-in code for ada@example.com: 123456"])
    assert.deepEqual(calls, [])
})

test("production sends the code with Resend and does not print it", async () => {
    const lines: string[] = []
    const calls: string[] = []
    const mailer = createMailer(
        { ...resendConfig, NODE_ENV: "production" },
        { info: (message) => lines.push(message) },
    )
    await withFetch(calls, async () => {
        await mailer.sendSignInCode("ada@example.com", "123456")
    })
    assert.deepEqual(lines, [])
    assert.deepEqual(calls, ["https://api.resend.com/emails"])
})

test("production sends notification emails with HTML, headers and an idempotency key", async () => {
    const requests: Request[] = []
    const original = globalThis.fetch
    globalThis.fetch = async (input, init) => {
        requests.push(new Request(input, init))
        return new Response(null, { status: 200 })
    }
    try {
        const mailer = createMailer(
            { ...resendConfig, NODE_ENV: "production" },
            { info: () => {} },
        )
        await mailer.sendEmail({
            to: "ada@example.com",
            subject: "New Post",
            html: "<p>Hi</p>",
            text: "Hi",
            headers: {
                "List-Unsubscribe":
                    "<https://api.example/unsubscribe/one-click?token=t>",
            },
            idempotencyKey: "email-delivery/d1",
        })
    } finally {
        globalThis.fetch = original
    }
    assert.equal(requests.length, 1)
    assert.equal(
        requests[0]!.headers.get("idempotency-key"),
        "email-delivery/d1",
    )
    assert.deepEqual(await requests[0]!.json(), {
        from: resendConfig.MAIL_FROM,
        to: ["ada@example.com"],
        subject: "New Post",
        html: "<p>Hi</p>",
        text: "Hi",
        headers: {
            "List-Unsubscribe":
                "<https://api.example/unsubscribe/one-click?token=t>",
        },
    })
})

test("a failed notification email rejects so the job retries", async () => {
    const original = globalThis.fetch
    globalThis.fetch = async () => new Response(null, { status: 503 })
    try {
        const mailer = createMailer(
            { ...resendConfig, NODE_ENV: "production" },
            { info: () => {} },
        )
        await assert.rejects(
            mailer.sendEmail({
                to: "a@example.com",
                subject: "s",
                html: "",
                text: "",
                headers: {},
                idempotencyKey: "k",
            }),
            /503/,
        )
    } finally {
        globalThis.fetch = original
    }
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
