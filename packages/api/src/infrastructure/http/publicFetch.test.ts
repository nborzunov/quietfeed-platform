import assert from "node:assert/strict"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { after, before, test } from "node:test"
import { gzipSync } from "node:zlib"
import { InvalidRawRssLink } from "../../domain/sources/source.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { onlyIfChanged, readIfChanged } from "./onlyIfChanged.js"
import { publicFetch } from "./publicFetch.js"

/* Talks to a real local server; a fake resolver chooses what DNS answers. */

let server: Server
let port: number
const requests: string[] = []

before(async () => {
    server = createServer((req, res) => {
        requests.push(`${req.method} ${req.headers["x-test"]} ${req.url}`)
        res.setHeader("connection", "close")
        if (req.url === "/gzip") {
            res.writeHead(200, { "content-encoding": "gzip", etag: "e" })
            res.end(gzipSync(Buffer.alloc(200_000)))
            return
        }
        if (req.url === "/declared") {
            res.writeHead(200, { "content-length": "200000" })
            res.write("x")
            return
        }
        if (req.url === "/refused") {
            res.writeHead(999).end("no bots")
            return
        }
        if (req.url === "/reason") {
            // Not possible with `writeHead`, which refuses such a reason.
            res.socket!.end(
                Buffer.from(
                    "HTTP/1.1 200 Хорошо\r\nconnection: close\r\n\r\nok",
                ),
            )
            return
        }
        if (req.url === "/unchanged") {
            res.writeHead(304).end()
            return
        }
        let body = ""
        req.on("data", (chunk) => (body += chunk))
        req.on("end", () => res.end(`hello ${body}`))
    })
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    port = (server.address() as AddressInfo).port
})

after(() => {
    server.closeAllConnections()
    server.close()
})

const local = [{ address: "127.0.0.1", family: 4 }]
const url = (path: string) => `http://source.example:${port}${path}`

test("a host whose address turns private at the connection is not reached", async () => {
    requests.length = 0
    const fetchPage = publicFetch({ resolve: async () => local })
    await assert.rejects(fetchPage(url("/feed")), InvalidRawRssLink)
    assert.deepEqual(requests, [])
})

test("a host with a public address is read, with its method, headers, body and address", async () => {
    requests.length = 0
    const fetchPage = publicFetch({
        resolve: async () => local,
        isAllowedAddress: () => true,
    })
    const response = await fetchPage(url("/feed"), {
        method: "POST",
        headers: new Headers({ "x-test": "yes" }),
        body: "you",
    })
    assert.ok(response instanceof Response)
    assert.equal(response.url, url("/feed"))
    assert.equal(await response.text(), "hello you")
    assert.equal((await fetchPage(url("/unchanged"))).status, 304)
    assert.deepEqual(requests, ["POST yes /feed", "GET undefined /unchanged"])
})

test("an answer over the limit is cut off, counted as unpacked, also below the check for changes", async () => {
    const fetchPage = publicFetch({
        resolve: async () => local,
        isAllowedAddress: () => true,
        maxBytes: 100_000,
    })
    const tooLarge = (error: unknown) =>
        error instanceof SourceUnavailable && /too large/.test(error.message)
    await assert.rejects(
        async () => (await fetchPage(url("/gzip"))).text(),
        tooLarge,
    )
    await assert.rejects(fetchPage(url("/declared")), tooLarge)
    await assert.rejects(
        readIfChanged([], () => onlyIfChanged(fetchPage)(url("/gzip"))),
        tooLarge,
    )
})

test("answers with an unusual status line are read as they are", async () => {
    const fetchPage = publicFetch({
        resolve: async () => local,
        isAllowedAddress: () => true,
    })
    const refused = await fetchPage(url("/refused"))
    assert.deepEqual([refused.status, refused.ok], [999, false])
    assert.equal(await (await fetchPage(url("/reason"))).text(), "ok")
})

test("an answer that is too large is the Source's fault", async () => {
    const fetchPage = publicFetch({
        resolve: async () => local,
        isAllowedAddress: () => true,
        maxBytes: 100_000,
    })
    await assert.rejects(fetchPage(url("/declared")), { fault: "source" })
})
