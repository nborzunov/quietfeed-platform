import assert from "node:assert/strict"
import { test } from "node:test"
import {
    SourceUnavailable,
    UNREACHABLE_AFTER_FAILURES,
} from "../../domain/sources/refreshPolicy.js"
import { Source } from "../../domain/sources/source.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import { refreshStateView } from "./refreshEvents.js"
import { refreshSource } from "./refreshSource.js"

const rssLink = "https://example.com/feed"

test("the crawl stops asking a Source that keeps failing until a reader refreshes it", async () => {
    let now = new Date("2026-11-18T12:00:00Z")
    const store = memoryRepositories({
        sources: [new Source({ rssLink, lastFetchAt: now })],
    })
    let calls = 0
    let down = true
    const deps = {
        ...store,
        feeds: {
            async fetch() {
                calls += 1
                if (down)
                    throw new SourceUnavailable("Provider unavailable (503)")
                return { title: "Back", fetchedAt: now, items: [] }
            },
        },
    }
    const state = async () =>
        (await store.sources.findByLink(rssLink))!.refresh.state
    const crawlForDays = async (days: number) => {
        const end = now.getTime() + days * 24 * 60 * 60 * 1000
        for (; now.getTime() < end; now = new Date(now.getTime() + 900_000))
            await refreshSource(rssLink, deps, "automatic", now).catch(() => {})
    }

    await crawlForDays(10)
    assert.equal(calls, 14)
    const stopped = refreshStateView(await state())
    assert.equal(stopped.error, "source-unreachable")
    assert.equal(stopped.dueAt, undefined)

    await assert.rejects(refreshSource(rssLink, deps, "manual", now))
    assert.equal(calls, 15)
    await crawlForDays(2)
    assert.equal(calls, 15)

    down = false
    await refreshSource(rssLink, deps, "manual", now)
    assert.equal(refreshStateView(await state()).error, undefined)
    await crawlForDays(1)
    assert.ok(calls > 17)
})

test("a removed Source keeps saying so once the app stops checking it", () => {
    assert.deepEqual(
        refreshStateView({
            error: "Source was not found",
            removed: true,
            dueAt: 1,
            automaticFailures: UNREACHABLE_AFTER_FAILURES,
        }),
        { error: "source-removed" },
    )
})
