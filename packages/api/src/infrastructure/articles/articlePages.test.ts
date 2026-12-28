import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { test } from "node:test"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { publicFetch } from "../http/publicFetch.js"
import { createSourceFetch } from "../rss/sourceTransport.js"
import { articlePages } from "./articlePages.js"

const never = new AbortController().signal
const words = "Some words, told at length. ".repeat(40)

function pages(
    body: string | Uint8Array<ArrayBuffer>,
    headers: Record<string, string> = {},
) {
    const calls: string[] = []
    const read = articlePages(async (input) => {
        calls.push(String(input))
        return new Response(body, {
            headers: { "content-type": "text/html", ...headers },
        })
    })
    return { calls, read: () => read("https://news.example/a/story", never) }
}

test("the article alone, with absolute addresses and no reader-counting picture; nothing on the page runs or loads", async () => {
    const { calls, read } = pages(`<html><head><title>Story</title>
        <base href="https://cdn.example/x/"><script src="/app.js"></script></head>
        <body onload="fail()"><nav>Menu</nav><article><h1>Story</h1><p>${words}</p>
        <script>document.querySelector("article").innerHTML = "Gone"</script>
        <p>${words}<a href="more">more</a></p><img src="//img.example/a.png">
        <img src="https://count.example/p.gif" width="1" height="1">
        <iframe src="https://ads.example/"></iframe></article></body></html>`)
    const article = await read()
    assert.equal(article?.title, "Story")
    const { content } = article!
    assert.match(content, /href="https:\/\/cdn\.example\/x\/more"/)
    assert.match(content, /src="https:\/\/img\.example\/a\.png"/)
    assert.doesNotMatch(content, /Menu|Gone|script|count\.example|ads\.example/)
    assert.deepEqual(calls, ["https://news.example/a/story"])
})

test("a page in an old character set reads right", async () => {
    // "Привет" in windows-1251.
    const hello = [0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]
    const text = new TextEncoder()
    const body = Uint8Array.from([
        ...text.encode(
            '<html><head><meta charset="windows-1251"><title>x</title></head><body><article><p>',
        ),
        ...hello,
        ...text.encode(` ${words}</p><p>${words}</p></article></body></html>`),
    ])
    assert.match((await pages(body).read())!.content, /Привет/)
})

test("no article: another kind of file, a page without one, and one that takes the parser too long", async () => {
    assert.equal(
        await pages("%PDF", { "content-type": "application/pdf" }).read(),
        undefined,
    )
    assert.equal(await pages("<html></html>").read(), undefined)
    const deep = `<html><body>${"<div><p>some words, here</p>".repeat(20_000)}`
    const started = performance.now()
    let ticks = 0
    const ticking = setInterval(() => ticks++, 50)
    await pages(deep).read()
    clearInterval(ticking)
    assert.ok(performance.now() - started < 9_000)
    // The server went on with other work meanwhile.
    assert.ok(ticks > 5, `${ticks} ticks`)
})

test("a page at a private address is not asked for, and one over the limit is not read whole", async () => {
    let asked = 0
    const server = createServer((_request, response) => {
        asked += 1
        response.setHeader("content-type", "text/html")
        response.end("x".repeat(5_000))
    }).listen(0, "127.0.0.1")
    await new Promise((resolve) => server.once("listening", resolve))
    const { port } = server.address() as AddressInfo
    const host = `127.0.0.1:${port}`
    try {
        const read = (trustedHosts: ReadonlySet<string>) =>
            articlePages(
                createSourceFetch({
                    trustedHosts,
                    fetchPage: publicFetch({ trustedHosts, maxBytes: 1_000 }),
                }),
            )(`http://${host}/a`, never)
        await assert.rejects(read(new Set()), SourceUnavailable)
        assert.equal(asked, 0)
        await assert.rejects(read(new Set([host])), /too large/)
    } finally {
        server.close()
    }
})
