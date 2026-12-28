import assert from "node:assert/strict"
import { test } from "node:test"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { Source } from "../../domain/sources/source.js"
import { telegramChannelLink } from "../../domain/sources/sourceLink.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { replacing, testStorage } from "../../test/support/testStorage.js"
import { refreshSource } from "./refreshSource.js"

const NOW = new Date("2026-12-28T12:00:00Z")
const channel = telegramChannelLink("channel")
const site = "https://example.com/feed"

const blocked = async (): Promise<never> => {
    throw new SourceUnavailable("Provider said 403", undefined, false, 403)
}
const works = async () => ({ fetchedAt: NOW, items: [] })

async function world() {
    const store = await testStorage({
        sources: [channel, site].map(
            (rssLink) => new Source({ rssLink, lastFetchAt: new Date(1) }),
        ),
    })
    return {
        store,
        deps: { ...featuresOff, ...store },
        counts: async () =>
            (await store.platformHealth.countsSince(new Date(0)))
                .map((row) => `${row.platform} ${row.result} ${row.refreshes}`)
                .sort(),
    }
}

test("a refresh counts for its platform, however it was started (#129)", async () => {
    const { deps, counts } = await world()
    const later = new Date(NOW.getTime() + 60 * 60 * 1000)
    const down = { ...deps, feeds: { fetch: blocked } }
    await assert.rejects(refreshSource(channel, down, "automatic", NOW))
    await assert.rejects(refreshSource(channel, down, "manual", later))
    await refreshSource(site, { ...deps, feeds: { fetch: works } }, "automatic")
    assert.deepEqual(await counts(), ["rss worked 1", "telegram blocked 2"])
})

test("a link that never loaded counts only once it works", async () => {
    const { deps, counts } = await world()
    const link = "https://new.example/feed"
    const down = { ...deps, feeds: { fetch: blocked } }
    await assert.rejects(refreshSource(link, down, "preview", NOW))
    assert.deepEqual(await counts(), [])
    const later = new Date(NOW.getTime() + 60 * 60 * 1000)
    await refreshSource(
        link,
        { ...deps, feeds: { fetch: works } },
        "preview",
        later,
    )
    assert.deepEqual(await counts(), ["rss worked 1"])
})

test("a refresh works though it cannot be counted", async () => {
    const { store, deps } = await world()
    await refreshSource(
        site,
        {
            ...deps,
            feeds: { fetch: works },
            platformHealth: replacing(store.platformHealth, {
                record: async () => {
                    throw new Error("no connection")
                },
            }),
        },
        "automatic",
        NOW,
    )
    const source = await store.sources.findByLink(site)
    assert.equal(source?.lastFetchAt.getTime(), NOW.getTime())
})
