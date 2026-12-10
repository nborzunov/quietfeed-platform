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

test("direct mail failures report immediately and notification failures still reject for retry", async () => {
    const failures: unknown[] = []
    const original = globalThis.fetch
    globalThis.fetch = async () => new Response(null, { status: 503 })
    try {
        const mailer = createMailer(
            { ...resendConfig, NODE_ENV: "production" },
            { info: () => {} },
            { onDirectDeliveryFailed: (error) => failures.push(error) },
        )
        await assert.rejects(
            mailer.sendSignInCode("a@example.com", "123456"),
            /503/,
        )
        await assert.rejects(mailer.sendAccountDeleted("a@example.com"), /503/)
        assert.equal(failures.length, 2)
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
        assert.equal(failures.length, 2)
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

test("MAIL_SINK_DIR writes each email as JSON outside production and is ignored in production", async () => {
    const { mkdtempSync, readdirSync, readFileSync, rmSync } =
        await import("node:fs")
    const { tmpdir } = await import("node:os")
    const path = await import("node:path")
    const dir = mkdtempSync(path.join(tmpdir(), "mail-sink-"))
    try {
        const mailer = createMailer(
            { NODE_ENV: "development", MAIL_SINK_DIR: dir },
            { info: () => {} },
        )
        await mailer.sendEmail({
            to: "ada@example.com",
            subject: "New Post",
            html: "<p>x</p>",
            text: "x",
            headers: { "List-Unsubscribe": "<https://example.com/u>" },
            idempotencyKey: "k",
        })
        const files = readdirSync(dir)
        assert.equal(files.length, 1)
        const stored = JSON.parse(
            readFileSync(path.join(dir, files[0]!), "utf8"),
        )
        assert.equal(stored.to, "ada@example.com")
        assert.equal(
            stored.headers["List-Unsubscribe"],
            "<https://example.com/u>",
        )

        const production = createMailer(
            { ...resendConfig, NODE_ENV: "production", MAIL_SINK_DIR: dir },
            { info: () => {} },
        )
        const calls: string[] = []
        await withFetch(calls, () =>
            production.sendSignInCode("ada@example.com", "1"),
        )
        assert.equal(readdirSync(dir).length, 1)
        assert.deepEqual(calls, ["https://api.resend.com/emails"])
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

const notification = {
    to: "a@example.com",
    subject: "s",
    html: "",
    text: "",
    headers: {},
    idempotencyKey: "email-delivery/d1",
}

async function withResponse(
    response: () => Response,
    work: () => Promise<void>,
) {
    const original = globalThis.fetch
    globalThis.fetch = async () => response()
    try {
        await work()
    } finally {
        globalThis.fetch = original
    }
}

test("a Resend send that hangs is aborted after the timeout given at wiring", async () => {
    const original = globalThis.fetch
    globalThis.fetch = (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
                reject(init.signal!.reason),
            )
        })
    try {
        const mailer = createMailer(
            { ...resendConfig, NODE_ENV: "production" },
            { info: () => {} },
            { sendTimeoutMs: 200 },
        )
        const started = Date.now()
        await assert.rejects(mailer.sendEmail(notification))
        assert.ok(Date.now() - started < 1_000, "aborted after about 200 ms")
    } finally {
        globalThis.fetch = original
    }
})

test("a reused idempotency key with a changed body means Resend already accepted the email", async () => {
    // Resend: 409 `invalid_idempotent_request` (https://resend.com/docs/api-reference/errors).
    await withResponse(
        () =>
            Response.json(
                {
                    statusCode: 409,
                    name: "invalid_idempotent_request",
                    message:
                        "Same idempotency key used with a different request payload.",
                },
                { status: 409 },
            ),
        async () => {
            const mailer = createMailer(
                { ...resendConfig, NODE_ENV: "production" },
                { info: () => {} },
            )
            await mailer.sendEmail(notification)
        },
    )
})

test("a concurrent request with the same key is still a retryable failure", async () => {
    await withResponse(
        () =>
            Response.json(
                {
                    statusCode: 409,
                    name: "concurrent_idempotent_requests",
                    message: "Another request with this key is in progress.",
                },
                { status: 409 },
            ),
        async () => {
            const mailer = createMailer(
                { ...resendConfig, NODE_ENV: "production" },
                { info: () => {} },
            )
            await assert.rejects(mailer.sendEmail(notification), /409/)
        },
    )
})
