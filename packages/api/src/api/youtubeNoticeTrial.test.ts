import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { test, type TestContext } from "node:test"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import {
    trialAddress,
    trialSigningKey,
    youtubeNoticeTrialRoutes,
} from "./youtubeNoticeTrial.js"

const secret = "a-trial-secret-of-at-least-32-characters"
const url = `/youtube-notices/${trialAddress(secret)}`
const channel = "UCQXaIyeRqHjK9EK41b8J3yQ"
const topic = `https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`

async function start(t: TestContext) {
    const logged: Record<string, unknown>[] = []
    const app = await createRouteTestApp(
        t,
        youtubeNoticeTrialRoutes({
            secret,
            log: { info: (facts) => logged.push(facts) },
        }),
    )
    return { app, logged }
}

test("the hub's question is answered with its challenge and the lease is logged", async (t) => {
    const { app, logged } = await start(t)
    const answer = await app.inject({
        url,
        query: {
            "hub.mode": "subscribe",
            "hub.topic": topic,
            "hub.challenge": "<b>123</b>",
            "hub.lease_seconds": "432000",
        },
    })
    assert.equal(answer.statusCode, 200)
    assert.equal(answer.body, "<b>123</b>")
    assert.match(String(answer.headers["content-type"]), /^text\/plain/)
    assert.equal(logged.length, 1)
    assert.equal(logged[0]?.leaseSeconds, "432000")
    assert.equal(logged[0]?.channel, channel)
})

test("another address or another topic is not found and not logged", async (t) => {
    const { app, logged } = await start(t)
    const query = { "hub.topic": topic, "hub.challenge": "1" }
    for (const request of [
        { url: "/youtube-notices/guess", query },
        { url, query: { ...query, "hub.topic": "https://a.example/feed" } },
        { url, query: {} },
        { url: "/youtube-notices/guess", method: "POST" as const },
    ])
        assert.equal((await app.inject(request)).statusCode, 404)
    assert.deepEqual(logged, [])
})

test("a Notice is logged with its video, dates and whether its signature is right", async (t) => {
    const { app, logged } = await start(t)
    const payload = `<feed><updated>2026-12-28T10:05:00Z</updated><entry>
<yt:videoId>C0GdnnJ7uTs</yt:videoId><yt:channelId>${channel}</yt:channelId>
<published>2026-12-28T10:00:00Z</published><updated>2026-12-28T10:01:00Z</updated>
</entry></feed>`
    const sign = (key: string) =>
        `sha1=${createHmac("sha1", key).update(payload).digest("hex")}`
    for (const signature of [
        sign(trialSigningKey(secret)),
        sign("other"),
        undefined,
    ]) {
        const answer = await app.inject({
            method: "POST",
            url,
            payload,
            headers: {
                "content-type": "application/atom+xml",
                ...(signature ? { "x-hub-signature": signature } : {}),
            },
        })
        assert.equal(answer.statusCode, 204)
    }
    assert.deepEqual(
        logged.map((facts) => facts.signature),
        ["sha1 valid", "sha1 wrong", "none"],
    )
    assert.equal(logged[0]?.video, "C0GdnnJ7uTs")
    assert.equal(logged[0]?.published, "2026-12-28T10:00:00Z")
    assert.equal(logged[0]?.updated, "2026-12-28T10:01:00Z")
})
