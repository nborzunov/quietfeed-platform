import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { test } from "node:test"
import assert from "node:assert/strict"
import { testStorage } from "../../test/support/testStorage.js"
import { Source } from "../../domain/sources/source.js"
import {
    refreshSource,
    refreshPostsAndSource,
    InvalidRssLink,
} from "./refreshSource.js"
import { featuresOff } from "../../test/support/featuresOff.js"
const link = "https://example.com/feed"
const now = new Date("2026-11-18T12:00:00Z")
test("failed attempts consume shared manual cooldown and state survives a new service invocation", async () => {
    const store = await testStorage({
        sources: [new Source({ rssLink: link, lastFetchAt: new Date(0) })],
    })
    let calls = 0
    const feeds = {
        fetch: async () => {
            calls++
            throw new Error("provider failed")
        },
    }
    await assert.rejects(
        refreshSource(link, { ...featuresOff, ...store, feeds }, "manual", now),
        InvalidRssLink,
    )
    await assert.rejects(
        refreshSource(
            link,
            { ...featuresOff, ...store, feeds },
            "manual",
            new Date(+now + 299999),
        ),
    )
    assert.equal(calls, 1)
    assert.equal(
        (await store.sources.findByLink(link))?.refresh.state.manualAt,
        +now,
    )
    await assert.rejects(
        refreshSource(
            link,
            { ...featuresOff, ...store, feeds },
            "manual",
            new Date(+now + 300000),
        ),
        InvalidRssLink,
    )
    assert.equal(calls, 2)
})
test("concurrent automatic and manual requests fetch once", async () => {
    // The scheduled crawl only refreshes stored Sources.
    const store = await testStorage({
        sources: [new Source({ rssLink: link, lastFetchAt: new Date(0) })],
    })
    let calls = 0
    let finish!: () => void
    const gate = new Promise<void>((resolve) => {
        finish = resolve
    })
    const feeds = {
        fetch: async () => {
            calls++
            await gate
            return { title: "Feed", fetchedAt: now, items: [] }
        },
    }
    const first = refreshSource(
        link,
        { ...featuresOff, ...store, feeds },
        "automatic",
        now,
    )
    const second = refreshPostsAndSource(
        link,
        { ...featuresOff, ...store, feeds },
        "manual",
        now,
    )
    finish()
    const [, overlap] = await Promise.all([first, second])
    // Storage leaves out the refresh times that are not set.
    const stored = (source: Source | null | undefined) =>
        JSON.parse(JSON.stringify(source))
    assert.deepEqual(
        stored(overlap.source),
        stored(await store.sources.findByLink(link)),
    )
    const skipped = await refreshPostsAndSource(
        link,
        { ...featuresOff, ...store, feeds },
        "manual",
        now,
    )
    assert.deepEqual(stored(skipped.source), stored(overlap.source))
    assert.equal(calls, 1)
})

test("provider retry instructions defer automatic and manual attempts without counting an empty result", async () => {
    const store = await testStorage({
        sources: [
            new Source({
                rssLink: link,
                lastFetchAt: new Date(1),
                refreshState: {
                    emptyCount: 4,
                    resetDay: new Date(2026, 10, 18, 8).toISOString(),
                },
            }),
        ],
    })
    let calls = 0
    const feeds = {
        fetch: async () => {
            calls++
            throw new SourceUnavailable("Provider rate limit", +now + 3600000)
        },
    }
    await assert.rejects(
        refreshSource(link, { ...featuresOff, ...store, feeds }, "manual", now),
        SourceUnavailable,
    )
    await refreshSource(
        link,
        { ...featuresOff, ...store, feeds },
        "manual",
        new Date(+now + 300000),
    )
    await refreshSource(
        link,
        { ...featuresOff, ...store, feeds },
        "automatic",
        new Date(+now + 300000),
    )
    assert.equal(calls, 1)
    const state = (await store.sources.findByLink(link))!.refresh.state
    assert.equal(state.emptyCount, 4)
    assert.equal(state.dueAt, +now + 3600000)
})

test("a reader's refresh waits while the Source's site asked for it, and says until when", async () => {
    const other = "https://example.com/other"
    const store = await testStorage({
        sources: [new Source({ rssLink: other, lastFetchAt: new Date(1) })],
    })
    const until = new Date(+now + 3_600_000)
    await store.siteWaits.hold("example.com", until)
    const asked: string[] = []
    const deps = {
        ...featuresOff,
        ...store,
        feeds: {
            fetch: async (rssLink: string) => {
                asked.push(rssLink)
                return { title: "Feed", fetchedAt: now, items: [] }
            },
        },
    }
    const { source, refreshed } = await refreshPostsAndSource(
        other,
        deps,
        "manual",
        now,
    )
    assert.equal(refreshed, false)
    assert.equal(source?.refresh.state.retryAt, +until)
    assert.deepEqual(asked, [])
    // A new Source is asked for: the reader adding it waits for the answer.
    await refreshSource("https://example.com/new", deps, "preview", now)
    assert.deepEqual(asked, ["https://example.com/new"])
    // After the wait it is asked again.
    await refreshSource(other, deps, "manual", until)
    assert.equal(asked.length, 2)
})
