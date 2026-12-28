import assert from "node:assert/strict"
import { createPublicKey, verify } from "node:crypto"
import { test } from "node:test"
import { generateVAPIDKeys } from "web-push"
import {
    testBrowser,
    testPushDevice,
} from "../../test/support/testPushDevice.js"
import { publicFetch } from "../http/publicFetch.js"
import { webPushSender } from "./webPushSender.js"

const keys = { ...generateVAPIDKeys(), subject: "mailto:push@example.com" }

test("a push is encrypted for its browser and signed with the server's key", async () => {
    const browser = testBrowser()
    const device = testPushDevice({ userId: "ada", keys: browser.keys })
    let sent: Request | undefined
    const sender = webPushSender({
        keys,
        log: { warn() {} },
        fetch: async (input, init) => {
            sent = new Request(input, init)
            return new Response(null, { status: 201 })
        },
    })
    assert.equal(
        await sender.send(device, '{"title":"Hi"}', { keepForMs: 60_000 }),
        "sent",
    )
    assert.equal(sent!.url, device.endpoint)
    assert.equal(sent!.headers.get("ttl"), "60")
    assert.equal(sent!.headers.get("content-encoding"), "aes128gcm")
    const body = new Uint8Array(await sent!.arrayBuffer())
    assert.deepEqual(browser.read(body), { title: "Hi" })
    assert.throws(() => testBrowser().read(body), "another browser reads it")

    const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(
        sent!.headers.get("authorization")!,
    )!
    assert.equal(key, keys.publicKey)
    const [head, claims, signature] = token!.split(".") as [
        string,
        string,
        string,
    ]
    const { aud, sub } = JSON.parse(
        Buffer.from(claims, "base64url").toString(),
    ) as Record<string, string>
    assert.deepEqual(
        [aud, sub],
        ["https://push.example.com", "mailto:push@example.com"],
    )
    const point = Buffer.from(keys.publicKey, "base64url")
    const publicKey = createPublicKey({
        format: "jwk",
        key: {
            kty: "EC",
            crv: "P-256",
            x: point.subarray(1, 33).toString("base64url"),
            y: point.subarray(33).toString("base64url"),
        },
    })
    assert.ok(
        verify(
            "sha256",
            Buffer.from(`${head}.${claims}`),
            { key: publicKey, dsaEncoding: "ieee-p1363" },
            Buffer.from(signature, "base64url"),
        ),
    )
})

test("an address that leads into the private network is refused, and never logged whole", async () => {
    const logged: unknown[] = []
    const sender = webPushSender({
        keys,
        log: { warn: (details) => logged.push(details) },
        fetch: publicFetch({
            resolve: async () => [{ address: "169.254.169.254", family: 4 }],
        }),
    })
    const device = testPushDevice({
        userId: "ada",
        endpoint: "https://inside.example.com/secret-address",
    })
    assert.equal(await sender.send(device, "{}", { keepForMs: 1 }), "refused")
    assert.deepEqual(logged, [{ service: "inside.example.com" }])
})

test("a redirect is not followed", async () => {
    let asked = 0
    const sender = webPushSender({
        keys,
        log: { warn() {} },
        fetch: async (_input, init) => {
            asked++
            assert.equal(init?.redirect, "manual")
            return new Response(null, {
                status: 307,
                headers: { location: "https://other.example/" },
            })
        },
    })
    const device = testPushDevice({ userId: "ada" })
    assert.equal(await sender.send(device, "{}", { keepForMs: 1 }), "refused")
    assert.equal(asked, 1)
})
