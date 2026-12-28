import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidRawRssLink } from "../../domain/sources/source.js"
import { createSourceFetch } from "./sourceTransport.js"

test("public Source transport uses controlled DNS and HTTP adapters", async () => {
    const transport = createSourceFetch({
        resolveHost: async () => ["8.8.8.8", "2001:4860:4860::8888"],
        fetchPage: async () => new Response("feed content"),
    })
    assert.equal(
        await (await transport("https://source.example/feed")).text(),
        "feed content",
    )
})

test("a Source with any private DNS result is rejected before HTTP", async () => {
    let requested = false
    const transport = createSourceFetch({
        resolveHost: async () => ["8.8.8.8", "127.0.0.1"],
        fetchPage: async () => {
            requested = true
            return new Response("private")
        },
    })
    await assert.rejects(
        () => transport("https://source.example/feed"),
        InvalidRawRssLink,
    )
    assert.equal(requested, false)
})

test("DNS failures and empty DNS results reject the Source", async () => {
    for (const resolveHost of [
        async () => [] as string[],
        async (): Promise<string[]> => {
            throw new Error("DNS down")
        },
    ]) {
        const transport = createSourceFetch({
            resolveHost,
            fetchPage: async () => {
                throw new Error("HTTP must not run")
            },
        })
        await assert.rejects(
            () => transport("https://source.example/feed"),
            InvalidRawRssLink,
        )
    }
})

test("private literal and local Source addresses are rejected before HTTP", async () => {
    const transport = createSourceFetch({
        resolveHost: async () => {
            throw new Error("DNS must not run")
        },
        fetchPage: async () => {
            throw new Error("HTTP must not run")
        },
    })
    for (const link of [
        "http://127.0.0.1/feed",
        "http://[::1]/feed",
        "http://[::ffff:127.0.0.1]/feed",
        "http://localhost/feed",
        "http://thing.local/feed",
    ]) {
        await assert.rejects(() => transport(link), InvalidRawRssLink)
    }
})

test("redirects to private DNS results are rejected before following them", async () => {
    const requested: string[] = []
    const transport = createSourceFetch({
        resolveHost: async (host) =>
            host === "source.example" ? ["8.8.8.8"] : ["10.0.0.1"],
        fetchPage: async (input) => {
            requested.push(String(input))
            return new Response(null, {
                status: 302,
                headers: { location: "http://private.example/feed" },
            })
        },
    })
    await assert.rejects(
        () => transport("https://source.example/feed"),
        InvalidRawRssLink,
    )
    assert.deepEqual(requested, ["https://source.example/feed"])
})

test("public relative redirects return the destination content", async () => {
    const transport = createSourceFetch({
        resolveHost: async () => ["8.8.8.8"],
        fetchPage: async (input) =>
            new URL(String(input)).pathname === "/old"
                ? new Response(null, {
                      status: 301,
                      headers: { location: "/new" },
                  })
                : new Response("new feed"),
    })
    assert.equal(
        await (await transport("https://source.example/old")).text(),
        "new feed",
    )
})

test("IPv6 forms of private addresses are private", async () => {
    for (const address of [
        "::ffff:7f00:1",
        "64:ff9b::7f00:1",
        "2002:7f00:1::",
        "::127.0.0.1",
    ]) {
        const transport = createSourceFetch({
            resolveHost: async () => [address],
            fetchPage: async () => assert.fail(`${address} was asked`),
        })
        await assert.rejects(
            transport("https://source.example/feed"),
            InvalidRawRssLink,
        )
        await assert.rejects(
            transport(`http://[${address}]/feed`),
            InvalidRawRssLink,
        )
    }
})
