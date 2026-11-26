import assert from "node:assert/strict"
import { test } from "node:test"
import { parseRedisUrl, reconnectDelay } from "./redisConnection.js"

test("a plain Redis URL keeps host, port, credentials and database", () => {
    assert.deepEqual(
        parseRedisUrl("redis://user:p%40ss@cache.internal:6380/2"),
        {
            host: "cache.internal",
            port: 6380,
            username: "user",
            password: "p@ss",
            db: 2,
            tls: undefined,
        },
    )
    assert.equal(parseRedisUrl("redis://localhost").port, 6379)
    assert.deepEqual(parseRedisUrl("rediss://:secret@cache.example").tls, {})
})

test("a Sentinel URL lists every sentinel and the master name", () => {
    const options = parseRedisUrl(
        "redis+sentinel://:secret@s1.internal:26379,s2.internal,[::1]:26380/mymaster/1?sentinelPassword=s%3Dx",
    )
    assert.deepEqual(options.sentinels, [
        { host: "s1.internal", port: 26379 },
        { host: "s2.internal", port: 26379 },
        { host: "::1", port: 26380 },
    ])
    assert.equal(options.name, "mymaster")
    assert.equal(options.password, "secret")
    assert.equal(options.db, 1)
    assert.equal(options.sentinelPassword, "s=x")
    assert.equal(options.tls, undefined)
    assert.equal(
        parseRedisUrl("rediss+sentinel://s1/m").enableTLSForSentinelMode,
        true,
    )
})

test("unsupported or incomplete URLs are rejected", () => {
    assert.throws(() => parseRedisUrl("http://localhost:6379"), /REDIS_URL/)
    assert.throws(
        () => parseRedisUrl("redis+sentinel://s1:26379"),
        /master name/,
    )
})

test("reconnect delays grow and stay capped", () => {
    assert.ok(reconnectDelay(1) < reconnectDelay(10))
    assert.ok(reconnectDelay(1_000) <= 5_100)
})
