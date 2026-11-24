import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidRawRssLink } from "../../domain/sources/source.js"
import { trustedFeedHosts } from "../config/configPlugin.js"
import { RssFeedFetcher } from "./rssFeedFetcher.js"
import { createSourceFetch } from "./sourceTransport.js"

const local = "http://127.0.0.1:4555/feed.xml"

test("the private-address guard is on by default: the production reader refuses loopback feeds", async () => {
    const reader = RssFeedFetcher.guarded()
    await assert.rejects(() => reader.resolve(local), InvalidRawRssLink)
    await assert.rejects(
        () => reader.resolve("http://localhost:4555/feed.xml"),
        InvalidRawRssLink,
    )
    const transport = createSourceFetch({
        fetchPage: async () => {
            throw new Error("HTTP must not run")
        },
    })
    await assert.rejects(() => transport(local), InvalidRawRssLink)
})

test("DEV_TRUSTED_FEED_HOSTS is ignored in production and empty when unset", () => {
    assert.equal(
        trustedFeedHosts({
            NODE_ENV: "production",
            DEV_TRUSTED_FEED_HOSTS: "127.0.0.1:4555",
        }).size,
        0,
    )
    assert.equal(trustedFeedHosts({ NODE_ENV: "development" }).size, 0)
    assert.deepEqual(
        [
            ...trustedFeedHosts({
                NODE_ENV: "test",
                DEV_TRUSTED_FEED_HOSTS: " 127.0.0.1:4555, LocalHost:9000 ,",
            }),
        ],
        ["127.0.0.1:4555", "localhost:9000"],
    )
})

test("a trusted host:port is exempt, but other ports and hosts stay guarded", async () => {
    const trusted = trustedFeedHosts({
        NODE_ENV: "development",
        DEV_TRUSTED_FEED_HOSTS: "127.0.0.1:4555",
    })
    const requested: string[] = []
    const transport = createSourceFetch({
        trustedHosts: trusted,
        fetchPage: async (input) => {
            requested.push(String(input instanceof Request ? input.url : input))
            return new Response("feed")
        },
    })
    assert.equal(await (await transport(local)).text(), "feed")
    assert.deepEqual(requested, [local])
    await assert.rejects(
        () => transport("http://127.0.0.1:4556/feed.xml"),
        InvalidRawRssLink,
    )
    await assert.rejects(
        () => transport("http://10.0.0.1:4555/feed.xml"),
        InvalidRawRssLink,
    )
    const reader = RssFeedFetcher.guarded(trusted)
    assert.equal(await reader.resolve(local), local)
})
