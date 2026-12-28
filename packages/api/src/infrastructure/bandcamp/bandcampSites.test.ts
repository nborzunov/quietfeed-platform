import assert from "node:assert/strict"
import { test } from "node:test"
import type { FeedFetchOptions } from "../../application/feeds/feedFetcher.js"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import { refreshSource } from "../../application/sources/refreshSource.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { testStorage } from "../../test/support/testStorage.js"
import {
    faultOf,
    SourceUnavailable,
} from "../../domain/sources/refreshPolicy.js"
import {
    InvalidProfileLink,
    Source,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import {
    type Answer,
    olderPages,
    recorded,
    siteSources,
} from "../../test/support/siteReplay.js"
import { UnreadableAnswer } from "../platforms/readAnswer.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { BandcampSites } from "./bandcampSites.js"

const SITE = "https://ghostly.bandcamp.com/music"
const NOW = Date.parse("2026-12-23T12:00:00Z")

function bandcamp(answers: { site?: Answer; details?: Answer } = {}) {
    const sources = siteSources((address) => {
        if (address.href === SITE)
            return answers.site ?? recorded("bandcamp/music.html.txt")
        if (address.pathname.endsWith("/band_details"))
            return answers.details ?? recorded("bandcamp/details.json")
        return undefined
    })
    return { sources, sites: new BandcampSites(sources, () => NOW) }
}

const release = (id: number, over: object = {}) => ({
    item_id: id,
    item_type: "album",
    title: `Release ${id}`,
    band_name: "Ghostly International",
    release_date: "01 Jan 2020 00:00:00 GMT",
    ...over,
})
const catalogue = (...discography: object[]) =>
    JSON.stringify({ id: 1560012315, name: "Ghostly", discography })

test("every link to an artist's site becomes one Source link", async () => {
    const reader = new RssFeedFetcher(bandcamp().sources)
    for (const link of [
        "https://ghostly.bandcamp.com",
        "https://Ghostly.bandcamp.com/music?from=search",
        "http://ghostly.bandcamp.com/merch",
    ])
        assert.equal(await reader.resolve(link), SITE, link)
})

test("links that are no artist, and missing artists, say so", async () => {
    const { sites } = bandcamp()
    for (const link of [
        "https://ghostly.bandcamp.com/album/new-moon-remixes",
        "https://bandcamp.com/discover",
        "https://bandcamp.com/",
    ])
        await assert.rejects(sites.resolve(new URL(link)), InvalidProfileLink)
    await assert.rejects(
        sites.resolve(new URL("https://nobody.bandcamp.com")),
        UnreadableProfile,
    )
    assert.equal(
        sites.handles(new URL("https://daily.bandcamp.com/feed")),
        false,
    )
})

test("a poll gives the label and its releases, newest first", async () => {
    const feed = await bandcamp().sites.latest(SITE)
    assert.equal(feed.title, "Ghostly International")
    assert.equal(feed.kind, "podcast")
    assert.equal(feed.imageUrl, "https://f4.bcbits.com/img/0001099272_10.jpg")
    assert.equal(feed.items.length, 5)
    const dates = feed.items.map((item) => Date.parse(item.pubDate))
    assert.deepEqual(
        dates,
        dates.toSorted((a, b) => b - a),
    )
    const newest = feed.items.find((item) => item.id.endsWith("/3345549482"))
    assert.equal(newest?.id, "bandcamp:ghostly/album/3345549482")
    assert.equal(newest?.title, "New Moon Remixes")
    assert.equal(newest?.contentSnippet, "Christopher Willits")
    assert.match(newest!.imageUrl!, /\/img\/a\d{10}_10\.jpg$/)
    // Each release leads to its own page, those listed as data too.
    for (const item of feed.items)
        assert.match(item.link, /\/(?:album|track)\/[\w-]+$/)
})

test("only another artist's release names its artist", async () => {
    const { sites } = bandcamp({
        details: catalogue(
            release(1, { band_name: "Ghostly" }),
            release(2, { artist_name: "Kate Bollinger" }),
        ),
    })
    assert.deepEqual(
        (await sites.latest(SITE)).items.map((item) => item.contentSnippet),
        ["", "Kate Bollinger"],
    )
})

test("an announced release arrives on the day it comes out", async () => {
    const { sites } = bandcamp({
        details: catalogue(
            release(1),
            release(2, { release_date: "24 Dec 2026 00:00:00 GMT" }),
            release(3, { release_date: null }),
        ),
    })
    assert.deepEqual(
        (await sites.latest(SITE)).items.map((item) => item.id),
        ["bandcamp:ghostly/album/1"],
    )
})

test("a site with one release, which has no list, leads to the site", async () => {
    const { sites } = bandcamp({
        site: `<div data-band='{"id":1560012315}'></div>`,
        details: catalogue(release(1, { item_type: "track" })),
    })
    const [item] = (await sites.latest(SITE)).items
    assert.equal(item?.id, "bandcamp:ghostly/track/1")
    assert.equal(item?.link, SITE)
})

test("older Posts reach the first release, with the ids polls give", async () => {
    const all = Array.from({ length: 120 }, (_, index) =>
        release(index + 1, {
            release_date: new Date(NOW - index * 86_400_000).toUTCString(),
        }),
    )
    const { sites } = bandcamp({ details: catalogue(...all.toReversed()) })
    const pages = await olderPages((cursor) => sites.readPage(SITE, cursor))
    assert.deepEqual(
        pages.map((page) => page.length),
        [50, 50, 20],
    )
    assert.equal(new Set(pages.flat()).size, 120)
    // A poll has them all: a reissue added today may carry a date from 2007.
    assert.deepEqual(
        (await sites.latest(SITE, { wholeHistory: true })).items.map(
            (item) => item.id,
        ),
        pages.flat(),
    )
    await assert.rejects(sites.readPage(SITE, "-1"), InvalidOlderPostsCursor)
})

test("an artist without releases is an empty Source", async () => {
    const { sites } = bandcamp({ details: catalogue() })
    assert.deepEqual((await sites.latest(SITE)).items, [])
    assert.deepEqual(await sites.readPage(SITE, undefined), { items: [] })
})

test("a gone site, a rate limit and changed answers are failures", async () => {
    await assert.rejects(
        bandcamp({ site: { status: 404 } }).sites.latest(SITE),
        (error: SourceUnavailable) => error.removed === true,
    )
    await assert.rejects(
        bandcamp({
            details: { status: 429, headers: { "retry-after": "600" } },
        }).sites.latest(SITE),
        (error: SourceUnavailable) => error.retryAt! > Date.now(),
    )
    for (const answers of [
        { site: "<html></html>" },
        { site: `<div data-band="{"></div>` },
        { details: `{"error":true}` },
    ])
        await assert.rejects(
            bandcamp(answers).sites.latest(SITE),
            SourceUnavailable,
        )
})

test("a release of a label and its artist is a Post of each", async () => {
    const other = "https://katebollinger.bandcamp.com/music"
    const sites = new BandcampSites(
        siteSources((address) =>
            address.pathname === "/music"
                ? recorded("bandcamp/music.html.txt")
                : recorded("bandcamp/details.json"),
        ),
        () => NOW,
    )
    const ids = async (link: string) =>
        (await sites.latest(link)).items.map((item) => item.id)
    const label = new Set(await ids(SITE))
    assert.equal((await ids(other)).filter((id) => label.has(id)).length, 0)
})

test("a retired list of Bandcamp's is no failure of the Source", async () => {
    for (const details of [{ status: 404 }, { status: 500 }, "{}"])
        await assert.rejects(
            bandcamp({ details }).sites.latest(SITE),
            (error: SourceUnavailable) =>
                !error.removed && faultOf(error) === "ours",
        )
})

test("refreshes read the whole catalogue only once the Source's history is loaded", async () => {
    const all = Array.from({ length: 120 }, (_, index) => release(index + 1))
    const history = SourceHistory.start(SITE, new Date(NOW))
    const complete = history.takePage([], undefined, new Date(NOW)).history
    const stored = async (
        mode: "preview" | "automatic" | "manual",
        sourceHistories: SourceHistory[],
    ) => {
        const { sites } = bandcamp({ details: catalogue(...all) })
        const store = await testStorage({
            sources: [new Source({ rssLink: SITE, lastFetchAt: new Date(0) })],
            sourceHistories,
        })
        const feeds = {
            fetch: (link: string, options?: FeedFetchOptions) =>
                sites.latest(link, options),
        }
        const deps = { ...featuresOff, ...store, feeds }
        return (await refreshSource(SITE, deps, mode, new Date(NOW))).length
    }
    for (const mode of ["preview", "automatic", "manual"] as const) {
        // Until then, an old release would arrive as a new Post.
        assert.equal(await stored(mode, []), 50, mode)
        assert.equal(await stored(mode, [history]), 50, mode)
        assert.equal(
            await stored(mode, [history.fail("gone", new Date(NOW))]),
            50,
            mode,
        )
        // From then on, one that is not stored was added later.
        assert.equal(await stored(mode, [complete]), 120, mode)
    }
})

test("releases that are all unreadable are a failure, not an empty Source", async () => {
    await assert.rejects(
        bandcamp({
            details: catalogue(release(1, { release_date: undefined })),
        }).sites.latest(SITE),
        UnreadableAnswer,
    )
    const announced = await bandcamp({
        details: catalogue(
            release(1, { release_date: "01 Jan 2027 00:00:00 GMT" }),
        ),
    }).sites.latest(SITE)
    assert.deepEqual(announced.items, [])
})

test("a site with only a release announced without a date is an empty Source", async () => {
    const { sites } = bandcamp({
        details: catalogue(release(1, { release_date: null })),
    })
    assert.deepEqual((await sites.latest(SITE)).items, [])
})
