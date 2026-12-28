import assert from "node:assert/strict"
import { test } from "node:test"
import { mostRefreshesFail } from "../../domain/sources/platformHealth.js"
import { PlatformsOff } from "../../domain/sources/platformsOff.js"
import { Source } from "../../domain/sources/source.js"
import { telegramChannelLink } from "../../domain/sources/sourceLink.js"
import { testStorage } from "../../test/support/testStorage.js"
import { watchPlatforms } from "./watchPlatforms.js"

const NOW = Date.parse("2026-12-28T12:00:00Z")
const HOUR = 60 * 60 * 1000

/** Channels last tried an hour ago; the first `failing` of them failed. */
function channels(total: number, failing: number, attemptAt = NOW - HOUR) {
    return Array.from(
        { length: total },
        (_, index) =>
            new Source({
                rssLink: telegramChannelLink(`channel${index}`),
                lastFetchAt: new Date(NOW - 48 * HOUR),
                refreshState: {
                    attemptAt,
                    ...(index < failing ? { error: "Provider said 403" } : {}),
                },
            }),
    )
}

async function watching(sources: Source[], off = PlatformsOff.none) {
    const { platformHealth } = await testStorage({ sources })
    return async (at = NOW) => {
        const reported: string[] = []
        await watchPlatforms(
            platformHealth,
            off,
            new Date(at),
            ({ platform }) => reported.push(platform),
        )
        return reported
    }
}

test("a platform fails when most of its Sources do, and never for one or two", () => {
    const fails = (tried: number, failed: number) =>
        mostRefreshesFail({ platform: "telegram", tried, failed })
    assert.equal(fails(1, 1), false)
    assert.equal(fails(2, 2), false)
    assert.equal(fails(3, 3), true)
    assert.equal(fails(6, 3), false)
    assert.equal(fails(5, 3), true)
})

test("the operator is told once, not at every look (#129)", async () => {
    const watch = await watching(channels(5, 4))
    assert.deepEqual(await watch(), ["telegram"])
    assert.deepEqual(await watch(NOW + 60_000), [])
    assert.deepEqual(await watch(NOW + 4.9 * HOUR), [])
})

test("while it goes on failing the operator is told again after six hours", async () => {
    // Tried again just before the second look.
    const watch = await watching(channels(5, 4, NOW + 5 * HOUR))
    assert.deepEqual(await watch(), ["telegram"])
    assert.deepEqual(await watch(NOW + 6 * HOUR - 1), [])
    assert.deepEqual(await watch(NOW + 6 * HOUR), ["telegram"])
})

test("of several instances looking at once, one tells the operator", async () => {
    const watch = await watching(channels(4, 4))
    const reports = await Promise.all([watch(), watch(), watch()])
    assert.deepEqual(reports.flat(), ["telegram"])
})

test("one broken Source, however often it is tried, raises nothing", async () => {
    const watch = await watching(channels(1, 1))
    assert.deepEqual(await watch(), [])
})

test("a platform the operator switched off is not reported", async () => {
    const watch = await watching(channels(5, 5), PlatformsOff.from("telegram"))
    assert.deepEqual(await watch(), [])
})

test("attempts of long ago, and links that never loaded, say nothing", async () => {
    const old = await watching(channels(5, 5, NOW - 7 * HOUR))
    assert.deepEqual(await old(), [])
    const never = channels(5, 5).map(
        ({ rssLink, refresh }) =>
            new Source({
                rssLink,
                lastFetchAt: new Date(0),
                refreshState: refresh.state,
            }),
    )
    const watch = await watching(never)
    assert.deepEqual(await watch(), [])
})

test("a state stored with a NUL does not stop the look at the others", async () => {
    const store = await testStorage({ sources: channels(5, 5) })
    await store.db.execute(
        `insert into sources (rss_link, platform, last_fetch_at, refresh_state) values ('https://old.example/feed', 'rss', now(), '{"error":"a \\u0000"}')`,
    )
    const attempts = await store.platformHealth.attemptsSince(new Date(0))
    assert.deepEqual(attempts, [{ platform: "telegram", tried: 5, failed: 5 }])
})
