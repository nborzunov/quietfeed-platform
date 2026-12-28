import assert from "node:assert/strict"
import test from "node:test"
import { scrubEvent } from "./scrubEvent.js"

test("a search problem keeps its own label", () => {
    for (const signal of [
        "search_index_unavailable",
        "search_index_behind",
        "search_index_outdated",
    ])
        assert.equal(
            scrubEvent({ type: undefined, tags: { signal } }).tags?.signal,
            signal,
        )
})

test("a failing platform is one issue per platform, and only a known name is sent (#129)", () => {
    const event = (platform: string) =>
        scrubEvent({
            type: undefined,
            tags: { signal: "platform_failing", platform },
        })
    assert.deepEqual(event("telegram").tags, {
        signal: "platform_failing",
        platform: "telegram",
    })
    assert.notDeepEqual(
        event("telegram").fingerprint,
        event("vimeo").fingerprint,
    )
    assert.deepEqual(event("https://t.me/s/secret").tags, {
        signal: "platform_failing",
    })
})

test("Sentry only receives allowlisted fields, even when secrets are embedded in text", () => {
    const secrets = [
        "reader@example.com",
        "session-token-secret",
        "cookie-value",
        "496021",
    ]
    const text = secrets.join(" ")
    const event = scrubEvent(
        {
            type: undefined,
            event_id: "abcd",
            release: "abc123",
            environment: "production",
            message: text,
            user: { email: secrets[0], id: secrets[1] },
            request: {
                url: `https://example.test/unsubscribe?token=${secrets[1]}`,
                headers: { Cookie: secrets[2], Authorization: secrets[1] },
                data: { email: secrets[0], code: secrets[3] },
            },
            tags: {
                signal: "request_5xx",
                route: "/auth/request-code",
                status: 502,
                job: text,
                custom: text,
            },
            extra: { nested: { content: text } },
            contexts: { app: { app_name: text } },
            breadcrumbs: [{ message: text, data: { body: text } }],
            fingerprint: [text],
            exception: {
                values: [
                    {
                        type: text,
                        value: text,
                        stacktrace: {
                            frames: [
                                {
                                    filename: text,
                                    function: text,
                                    context_line: text,
                                    lineno: 12,
                                    colno: 9,
                                },
                            ],
                        },
                    },
                ],
            },
        },
        new Set(["/auth/request-code"]),
    )

    for (const secret of secrets)
        assert.ok(!JSON.stringify(event).includes(secret))
    assert.deepEqual(event.tags, {
        signal: "request_5xx",
        route: "/auth/request-code",
        status: 502,
    })
    assert.deepEqual(event.exception?.values?.[0]?.stacktrace?.frames, [
        { lineno: 12, colno: 9 },
    ])
    assert.equal(event.release, "abc123")
    assert.equal(event.environment, "production")
})
