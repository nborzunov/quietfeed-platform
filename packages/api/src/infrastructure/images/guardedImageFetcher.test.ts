import assert from "node:assert/strict"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import type { LookupAddress } from "node:dns"
import { after, before, describe, test } from "node:test"
import { ImageRejected } from "../../application/images/imageArchive.js"
import { isPublicAddress } from "../../domain/sources/publicAddress.js"
import {
    createGuardedImageFetcher,
    MAX_IMAGE_BYTES,
} from "./guardedImageFetcher.js"
import type { ResolveHost } from "../http/guardedLookup.js"

/*
 * The fetcher talks to a real local HTTP server. In most tests 127.0.0.1 stands
 * in for a public address (the policy is widened for exactly that address);
 * hostnames are answered by a fake resolver so tests choose what DNS returns.
 */

const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
)

const STAND_IN_PUBLIC = "127.0.0.1"
const v4 = (address: string): LookupAddress => ({ address, family: 4 })
const v6 = (address: string): LookupAddress => ({ address, family: 6 })

let server: Server
let port: number
const requests: string[] = []

function url(host: string, path: string) {
    return `http://${host}:${port}${path}`
}

before(async () => {
    server = createServer((req, res) => {
        requests.push(`${req.headers.host}${req.url}`)
        const path = new URL(req.url ?? "/", "http://x")
        // Close every connection so each request needs a fresh DNS lookup.
        res.setHeader("connection", "close")
        switch (path.pathname) {
            case "/img.png":
                res.writeHead(200, {
                    "content-type": "image/png; charset=binary",
                })
                res.end(PNG)
                return
            case "/redirect":
                res.writeHead(302, { location: path.searchParams.get("to")! })
                res.end()
                return
            case "/loop":
                res.writeHead(301, { location: "/loop" })
                res.end()
                return
            case "/html":
                res.writeHead(200, { "content-type": "text/html" })
                res.end("<html></html>")
                return
            case "/svg":
                res.writeHead(200, { "content-type": "image/svg+xml" })
                res.end("<svg xmlns='http://www.w3.org/2000/svg'/>")
                return
            case "/untyped":
                res.writeHead(200)
                res.end(PNG)
                return
            case "/big-declared":
                res.writeHead(200, {
                    "content-type": "image/png",
                    "content-length": String(MAX_IMAGE_BYTES + 1),
                })
                res.write(PNG)
                return
            case "/big-stream": {
                res.writeHead(200, { "content-type": "image/png" })
                const chunk = Buffer.alloc(1024 * 1024)
                let sent = 0
                const write = () => {
                    while (sent <= MAX_IMAGE_BYTES) {
                        sent += chunk.length
                        if (!res.write(chunk)) {
                            res.once("drain", write)
                            return
                        }
                    }
                    res.end()
                }
                res.on("error", () => undefined)
                write()
                return
            }
            case "/missing":
                res.writeHead(404, { "content-type": "text/plain" })
                res.end("gone")
                return
            case "/down":
                res.writeHead(503)
                res.end()
                return
            case "/hang":
                return
            default:
                res.writeHead(500)
                res.end()
        }
    })
    await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", () => resolve()),
    )
    port = (server.address() as AddressInfo).port
})

after(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
})

function fetcher(
    resolve: ResolveHost = async () => [v4(STAND_IN_PUBLIC)],
    extra: Parameters<typeof createGuardedImageFetcher>[0] = {},
) {
    return createGuardedImageFetcher({
        resolve,
        isAllowedAddress: (address) =>
            address === STAND_IN_PUBLIC || isPublicAddress(address),
        ...extra,
    })
}

async function rejects(
    promise: Promise<unknown>,
    pattern: RegExp,
): Promise<void> {
    await assert.rejects(promise, (error: unknown) => {
        assert.ok(error instanceof ImageRejected, `not rejected: ${error}`)
        assert.match(error.message, pattern)
        return true
    })
}

describe("address policy", () => {
    test("refuses every non-public address form", () => {
        for (const address of [
            "127.0.0.1",
            "127.255.255.254",
            "10.0.0.1",
            "172.16.0.1",
            "172.31.255.255",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "0.1.2.3",
            "255.255.255.255",
            "224.0.0.1",
            "192.0.0.8",
            "192.0.2.1",
            "198.18.0.1",
            "198.51.100.7",
            "203.0.113.9",
            "240.0.0.1",
            "0177.0.0.1",
            "2130706433",
            "::",
            "::1",
            "fe80::1",
            "fe80::1%eth0",
            "fc00::1",
            "fd12:3456::1",
            "fec0::1",
            "ff02::1",
            "::ffff:127.0.0.1",
            "::ffff:10.0.0.1",
            "::ffff:7f00:1",
            "::ffff:169.254.169.254",
            "::ffff:0.0.0.0",
            "::127.0.0.1",
            "64:ff9b::7f00:1",
            "64:ff9b:1::a00:1",
            "2002:7f00:1::",
            "2001::1",
            "2001:db8::1",
            "100::1",
            "localhost",
            "",
            "not-an-ip",
        ]) {
            assert.equal(isPublicAddress(address), false, address)
        }
    })

    test("allows public unicast addresses, including IPv4-mapped public ones", () => {
        for (const address of [
            "8.8.8.8",
            "1.1.1.1",
            "93.184.216.34",
            "2606:4700:4700::1111",
            "2a00:1450:4001:80b::200e",
            "::ffff:8.8.8.8",
        ]) {
            assert.equal(isPublicAddress(address), true, address)
        }
    })
})

describe("guarded image fetcher", () => {
    test("downloads a public image", async () => {
        const image = await fetcher().fetch(url("cdn.test", "/img.png"))
        assert.equal(image.contentType, "image/png")
        assert.deepEqual(image.bytes, PNG)
    })

    test("refuses literal private and loopback hosts before connecting", async () => {
        const strict = createGuardedImageFetcher({
            resolve: async () => {
                throw new Error("DNS must not run for literal hosts")
            },
        })
        const before = requests.length
        for (const host of [
            "127.0.0.1",
            "[::1]",
            "[::ffff:127.0.0.1]",
            "[::ffff:7f00:1]",
            "0.0.0.0",
            "[::]",
            "169.254.169.254",
            "10.0.0.1",
            "2130706433",
            "0x7f.1",
        ]) {
            await rejects(strict.fetch(url(host, "/img.png")), /non-public/)
        }
        assert.equal(requests.length, before)
        await strict.close()
    })

    test("refuses hosts whose DNS answers include any non-public address", async () => {
        const before = requests.length
        for (const answers of [
            [v4("10.0.0.1")],
            [v4("127.0.0.1")],
            [v4("0.0.0.0")],
            [v6("::")],
            [v6("::1")],
            [v6("::ffff:127.0.0.1")],
            [v6("fe80::1")],
            [v4("8.8.8.8"), v4("192.168.0.10")],
            [],
        ]) {
            const strict = createGuardedImageFetcher({
                resolve: async () => answers,
            })
            await rejects(
                strict.fetch(url("evil.test", "/img.png")),
                /non-public|no addresses/,
            )
            await strict.close()
        }
        assert.equal(requests.length, before)
    })

    test("resolves on every connection, so DNS rebinding to a private address is refused", async () => {
        let lookups = 0
        const rebinding = fetcher(async () => {
            lookups += 1
            return lookups === 1 ? [v4(STAND_IN_PUBLIC)] : [v4("10.0.0.1")]
        })
        const before = requests.length
        // The redirect goes back to the same host; its fresh lookup now rebinds.
        await rejects(
            rebinding.fetch(
                url(
                    "rebind.test",
                    `/redirect?to=${encodeURIComponent("/img.png")}`,
                ),
            ),
            /non-public/,
        )
        assert.equal(lookups, 2)
        assert.equal(requests.length - before, 1)
        // A later download from the same host is refused too.
        await rejects(
            rebinding.fetch(url("rebind.test", "/img.png")),
            /non-public/,
        )
        await rebinding.close()
    })

    test("checks every redirect hop", async () => {
        const resolve: ResolveHost = async (host) =>
            host === "internal.test"
                ? [v4("192.168.0.5")]
                : [v4(STAND_IN_PUBLIC)]
        const guarded = fetcher(resolve)
        for (const to of [
            "http://127.0.0.2/img.png",
            "http://[::1]/img.png",
            "http://169.254.169.254/latest/meta-data/",
            "http://0.0.0.0/img.png",
            `http://internal.test:${port}/img.png`,
        ]) {
            await rejects(
                guarded.fetch(
                    url("cdn.test", `/redirect?to=${encodeURIComponent(to)}`),
                ),
                /non-public/,
            )
        }
        await rejects(
            guarded.fetch(
                url(
                    "cdn.test",
                    `/redirect?to=${encodeURIComponent("file:///etc/passwd")}`,
                ),
            ),
            /Only http and https/,
        )
        await rejects(guarded.fetch(url("cdn.test", "/loop")), /Too many/)

        const followed = await guarded.fetch(
            url(
                "cdn.test",
                `/redirect?to=${encodeURIComponent(url("other.test", "/img.png"))}`,
            ),
        )
        assert.deepEqual(followed.bytes, PNG)
        await guarded.close()
    })

    test("refuses bodies over 10 MB, declared or streamed", async () => {
        const guarded = fetcher()
        await rejects(
            guarded.fetch(url("cdn.test", "/big-declared")),
            /size limit/,
        )
        await rejects(
            guarded.fetch(url("cdn.test", "/big-stream")),
            /size limit/,
        )
        await guarded.close()
    })

    test("refuses non-image content types", async () => {
        const guarded = fetcher()
        for (const path of ["/html", "/svg", "/untyped"]) {
            await rejects(guarded.fetch(url("cdn.test", path)), /not an image/)
        }
        await guarded.close()
    })

    test("4xx is permanent; 5xx, timeouts and DNS failures are retryable", async () => {
        const guarded = fetcher(undefined, { headersTimeoutMs: 300 })
        await rejects(guarded.fetch(url("cdn.test", "/missing")), /404/)
        for (const path of ["/down", "/hang"]) {
            await assert.rejects(
                guarded.fetch(url("cdn.test", path)),
                (error) => !(error instanceof ImageRejected),
            )
        }
        await guarded.close()

        const dnsDown = fetcher(async () => {
            throw Object.assign(new Error("getaddrinfo EAI_AGAIN"), {
                code: "EAI_AGAIN",
            })
        })
        await assert.rejects(
            dnsDown.fetch(url("cdn.test", "/img.png")),
            (error) => !(error instanceof ImageRejected),
        )
        await dnsDown.close()
    })

    test("refuses non-http schemes, credentials and invalid URLs", async () => {
        const guarded = fetcher()
        await rejects(guarded.fetch("file:///etc/passwd"), /Only http/)
        await rejects(guarded.fetch("ftp://cdn.test/a.png"), /Only http/)
        await rejects(
            guarded.fetch(url("u:p@cdn.test", "/img.png")),
            /credentials/,
        )
        await rejects(guarded.fetch("not a url"), /invalid/)
        await guarded.close()
    })
})
