import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    InvalidProfileLink,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import { exportedFeedLink } from "../../domain/sources/sourceLink.js"
import {
    type Answer,
    olderPages,
    recorded,
    siteSources,
} from "../../test/support/siteReplay.js"
import { UnreadableAnswer } from "../platforms/readAnswer.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { VimeoCreators } from "./vimeoCreators.js"
import { vimeoTime } from "./vimeoTime.js"

const CREATOR = "https://vimeo.com/user469120"

function vimeo(over: Record<string, Answer> = {}) {
    const sources = siteSources((address) => {
        const { pathname, searchParams } = address
        const page = searchParams.get("page")
        const key = page ? `${pathname}?page=${page}` : pathname
        if (key in over) return over[key]
        if (/^\/api\/v2\/(?:beeple|user469120)\/info\.json$/.test(pathname))
            return recorded("vimeo/info.json")
        if (pathname === "/api/v2/user469120/videos.json")
            return recorded(`vimeo/videos-${page}.json`)
        return {
            "/user469120/videos/page:6/sort:date": recorded(
                "vimeo/page-6.html.txt",
            ),
            "/user469120/videos/page:7/sort:date": recorded(
                "vimeo/page-27.html.txt",
            ).replaceAll("page:27", "page:7"),
        }[pathname]
    })
    return { sources, creators: new VimeoCreators(sources) }
}

const API_PAGE = "/api/v2/user469120/videos.json?page=1"

test("every link to a creator becomes one Source link", async () => {
    const reader = new RssFeedFetcher(vimeo().sources)
    for (const link of [
        "https://vimeo.com/beeple",
        "https://www.vimeo.com/beeple/videos",
        CREATOR,
    ])
        assert.equal(await reader.resolve(link), CREATOR, link)
    assert.equal(exportedFeedLink(CREATOR), `${CREATOR}/videos/rss`)
})

test("links that are no creator, and missing creators, say so", async () => {
    const { creators } = vimeo()
    for (const path of ["/218020728", "/channels/staffpicks", "/"])
        await assert.rejects(
            creators.resolve(new URL(path, "https://vimeo.com")),
            InvalidProfileLink,
        )
    await assert.rejects(
        creators.resolve(new URL("https://vimeo.com/nobody")),
        UnreadableProfile,
    )
    // Feeds followed before stay feeds.
    for (const path of [
        "/beeple/videos/rss",
        "/channels/staffpicks/videos/rss",
    ])
        assert.equal(
            creators.handles(new URL(path, "https://vimeo.com")),
            false,
        )
})

test("a poll gives the creator and videos", async () => {
    const feed = await vimeo().creators.latest(CREATOR)
    assert.equal(feed.title, "beeple")
    assert.equal(feed.kind, "video")
    assert.ok(feed.imageUrl)
    const [video] = feed.items
    assert.equal(video?.id, "vimeo:373282036")
    assert.equal(video?.title, "MANIFEST VJ PACK")
    assert.equal(video?.link, "https://vimeo.com/373282036")
    assert.equal(video?.pubDate, "2019-11-15T01:16:13.000Z")
    assert.match(video!.content, /^<p>All video/)
    assert.doesNotMatch(video!.content, /&lt;br/)
})

test("older Posts go on from the API to the web pages, to the end", async () => {
    const { creators } = vimeo()
    const pages = await olderPages((cursor) =>
        creators.readPage(CREATOR, cursor),
    )
    assert.deepEqual(
        pages.map((page) => page.length),
        [2, 2, 2, 2, 0],
    )
    assert.equal(new Set(pages.flat()).size, 8)
    assert.deepEqual(
        (await creators.latest(CREATOR)).items.map((item) => item.id),
        pages[0],
    )
    const { items } = await creators.readPage(CREATOR, "web:6")
    for (const item of items) {
        assert.ok(item.title)
        assert.match(item.pubDate, /^20\d\d-/)
        assert.match(item.imageUrl!, /^https:\/\/i\.vimeocdn\.com\//)
    }
    for (const cursor of ["api:4", "web:0", "6"])
        await assert.rejects(
            creators.readPage(CREATOR, cursor),
            InvalidOlderPostsCursor,
        )
})

test("a creator whose web pages are closed ends where the API ends", async () => {
    const { creators } = vimeo({
        "/user469120/videos/page:6/sort:date": { status: 410 },
    })
    assert.deepEqual(await creators.readPage(CREATOR, "web:6"), { items: [] })
})

test("a creator without videos is an empty Source", async () => {
    const { creators } = vimeo({ [API_PAGE]: "[]" })
    assert.deepEqual((await creators.latest(CREATOR)).items, [])
    assert.deepEqual(await creators.readPage(CREATOR, undefined), { items: [] })
})

test("a gone creator, a rate limit and changed answers are failures", async () => {
    await assert.rejects(
        vimeo({
            "/api/v2/user469120/info.json": { status: 404 },
        }).creators.latest(CREATOR),
        (error: SourceUnavailable) => error.removed === true,
    )
    await assert.rejects(
        vimeo({
            [API_PAGE]: { status: 429, headers: { "retry-after": "600" } },
        }).creators.latest(CREATOR),
        (error: SourceUnavailable) => error.retryAt! > Date.now(),
    )
    await assert.rejects(
        vimeo({ [API_PAGE]: "{}" }).creators.latest(CREATOR),
        SourceUnavailable,
    )
    await assert.rejects(
        vimeo({
            "/user469120/videos/page:6/sort:date": "<html></html>",
        }).creators.readPage(CREATOR, "web:6"),
        SourceUnavailable,
    )
})

test("API times are read on New York's clock, summer and winter", () => {
    const at = (time?: string) => vimeoTime(time)?.toISOString()
    assert.equal(at("2026-10-30 13:23:23"), "2026-10-30T17:23:23.000Z")
    assert.equal(at("2019-11-14 20:16:13"), "2019-11-15T01:16:13.000Z")
    assert.equal(at("soon"), undefined)
    assert.equal(at(undefined), undefined)
})

test("videos that are all unreadable are a failure, not an empty Source", async () => {
    const { creators } = vimeo({
        [API_PAGE]: JSON.stringify([{ videoId: 1, title: "One" }]),
        "/user469120/videos/page:6/sort:date": recorded(
            "vimeo/page-6.html.txt",
        ).replaceAll("<time", "<span"),
    })
    await assert.rejects(creators.latest(CREATOR), UnreadableAnswer)
    await assert.rejects(creators.readPage(CREATOR, "web:6"), UnreadableAnswer)
})
