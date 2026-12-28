import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import {
    faultOf,
    SourceUnavailable,
} from "../../domain/sources/refreshPolicy.js"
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
import { SoundCloudArtists } from "./soundCloudArtists.js"

const ARTIST = "https://api.soundcloud.com/users/2976616"
const ids = (name: string) =>
    (
        JSON.parse(recorded(`soundcloud/${name}`)) as {
            collection: { id: number }[]
        }
    ).collection.map(({ id }) => `soundcloud:${id}`)

/** SoundCloud as recorded; `over` answers first. */
function soundCloud(over: (address: URL) => Answer | undefined = () => {}) {
    const tracks: Record<string, string> = {}
    let offset = ""
    for (const page of [1, 2, 3, 4]) {
        const body = recorded(`soundcloud/tracks-${page}.json`)
        tracks[offset] = body
        const { next_href: next } = JSON.parse(body) as { next_href?: string }
        if (next) offset = new URL(next).searchParams.get("offset")!
    }
    const sources = siteSources((address) => {
        const own = over(address)
        if (own !== undefined) return own
        if (address.hostname === "soundcloud.com")
            return {
                "/flume": recorded("soundcloud/page-artist.html.txt"),
                "/discover": recorded("soundcloud/page-discover.html.txt"),
                "/flume/all-of-the-worlds": recorded(
                    "soundcloud/page-track.html.txt",
                ),
            }[address.pathname]
        if (address.searchParams.get("client_id") !== "fixtureclientid")
            return { status: 401 }
        return address.pathname.endsWith("/tracks")
            ? tracks[address.searchParams.get("offset") ?? ""]
            : recorded("soundcloud/user.json")
    })
    return { sources, artists: new SoundCloudArtists(sources) }
}

test("every link to an artist becomes one Source link", async () => {
    const reader = new RssFeedFetcher(soundCloud().sources)
    for (const link of [
        "https://soundcloud.com/flume",
        "https://www.soundcloud.com/flume?utm_source=clipboard",
        "https://m.soundcloud.com/flume",
        ARTIST,
    ])
        assert.equal(await reader.resolve(link), ARTIST, link)
    assert.equal(
        exportedFeedLink(ARTIST),
        "https://feeds.soundcloud.com/users/soundcloud:users:2976616/sounds.rss",
    )
})

test("links that are no artist, and missing artists, say so", async () => {
    const { artists } = soundCloud()
    for (const path of ["/flume/all-of-the-worlds", "/discover"])
        await assert.rejects(
            artists.resolve(new URL(path, "https://soundcloud.com")),
            InvalidProfileLink,
        )
    await assert.rejects(
        artists.resolve(new URL("https://soundcloud.com/nobody")),
        UnreadableProfile,
    )
    assert.equal(
        artists.handles(
            new URL("https://feeds.soundcloud.com/users/1/sounds.rss"),
        ),
        false,
    )
})

test("a poll gives the artist and tracks as podcast Posts", async () => {
    const feed = await soundCloud().artists.latest(ARTIST)
    assert.equal(feed.title, "Flume")
    assert.equal(feed.kind, "podcast")
    assert.match(feed.imageUrl!, /-t500x500\.jpg$/)
    assert.deepEqual(
        feed.items.map((item) => item.id),
        ids("tracks-1.json"),
    )
    const [track] = feed.items
    assert.equal(track?.title, "All Of The Worlds")
    assert.equal(track?.link, "https://soundcloud.com/flume/all-of-the-worlds")
    assert.equal(track?.pubDate, "2025-08-22T00:00:00.000Z")
    assert.match(track!.imageUrl!, /-t500x500\.jpg$/)
})

test("older Posts reach the first track, with the ids polls give", async () => {
    const { artists } = soundCloud()
    assert.deepEqual(
        await olderPages((cursor) => artists.readPage(ARTIST, cursor)),
        [1, 2, 3, 4].map((page) => ids(`tracks-${page}.json`)),
    )
    await assert.rejects(
        artists.readPage(ARTIST, "a cursor/of ours"),
        InvalidOlderPostsCursor,
    )
})

test("the site's client id is found once, and again when it is retired", async () => {
    let current = "old"
    const { sources, artists } = soundCloud((address) => {
        if (address.pathname === "/discover")
            return recorded("soundcloud/page-discover.html.txt").replace(
                "fixtureclientid",
                current,
            )
        const id = address.searchParams.get("client_id")
        if (id && id !== current) return { status: 401 }
        if (id)
            return address.pathname.endsWith("/tracks")
                ? recorded("soundcloud/tracks-1.json")
                : recorded("soundcloud/user.json")
        return undefined
    })
    const asked = () =>
        sources.calls.filter((address) => address.endsWith("/discover")).length
    await artists.latest(ARTIST)
    await artists.latest(ARTIST)
    assert.equal(asked(), 1)
    current = "new"
    assert.ok((await artists.latest(ARTIST)).items.length > 0)
    assert.equal(asked(), 2)
})

test("a gone artist, a rate limit and a changed answer are failures", async () => {
    const api = (answer: Answer) =>
        soundCloud((address) =>
            address.hostname.startsWith("api") ? answer : undefined,
        ).artists.latest(ARTIST)
    await assert.rejects(
        api({ status: 404 }),
        (error: SourceUnavailable) => error.removed === true,
    )
    await assert.rejects(
        api({ status: 429, headers: { "retry-after": "600" } }),
        (error: SourceUnavailable) => error.retryAt! > Date.now(),
    )
    for (const body of ["{}", "<html></html>"])
        await assert.rejects(api(body), SourceUnavailable)
    await assert.rejects(
        soundCloud((address) =>
            address.pathname === "/discover" ? "<html></html>" : undefined,
        ).artists.latest(ARTIST),
        SourceUnavailable,
    )
})

test("an artist without tracks is an empty Source", async () => {
    const { artists } = soundCloud((address) =>
        address.pathname.endsWith("/tracks")
            ? recorded("soundcloud/tracks-4.json")
            : undefined,
    )
    assert.deepEqual((await artists.latest(ARTIST)).items, [])
    assert.deepEqual(await artists.readPage(ARTIST, undefined), { items: [] })
})

test("a page every artist needs, or a refused client id, is no failure of the Source", async () => {
    const ours = (error: SourceUnavailable) =>
        !error.removed && faultOf(error) === "ours"
    for (const page of [{ status: 404 }, { status: 500 }, "<html></html>"])
        await assert.rejects(
            soundCloud((address) =>
                address.pathname === "/discover" ? page : undefined,
            ).artists.latest(ARTIST),
            ours,
        )
    await assert.rejects(
        soundCloud((address) =>
            address.hostname.startsWith("api") ? { status: 401 } : undefined,
        ).artists.latest(ARTIST),
        ours,
    )
})

test("an artist SoundCloud keeps from everyone is that Source's failure", async () => {
    for (const status of [401, 403])
        await assert.rejects(
            soundCloud((address) => {
                return address.pathname.startsWith("/users/2976616")
                    ? { status }
                    : undefined
            }).artists.latest(ARTIST),
            (error: SourceUnavailable) => faultOf(error) === "source",
        )
})

test("a block of every artist's address is ours, though the rest of SoundCloud answers", async () => {
    for (const status of [401, 403])
        await assert.rejects(
            soundCloud((address) =>
                address.pathname.startsWith("/users/")
                    ? { status }
                    : address.hostname.startsWith("api")
                      ? "{}"
                      : undefined,
            ).artists.latest(ARTIST),
            (error: SourceUnavailable) => faultOf(error) === "ours",
        )
})

test("a refused search for the client id is repeated once", async () => {
    for (const status of [401, 403]) {
        let refusals = 1
        const { artists } = soundCloud((address) =>
            address.pathname === "/discover" && refusals-- > 0
                ? { status }
                : undefined,
        )
        assert.ok((await artists.latest(ARTIST)).items.length > 0)
    }
})

test("a search for the client id refused again is not tried a third time", async () => {
    const { sources, artists } = soundCloud((address) =>
        address.pathname === "/discover" ? { status: 403 } : undefined,
    )
    await assert.rejects(
        artists.readPage(ARTIST, undefined),
        (error: SourceUnavailable) => faultOf(error) === "ours",
    )
    assert.equal(sources.calls.length, 2)
})

test("tracks that are all unreadable are a failure, not an empty Source", async () => {
    const { artists } = soundCloud((address) =>
        address.pathname.endsWith("/tracks")
            ? JSON.stringify({ collection: [{ trackId: 1, title: "One" }] })
            : undefined,
    )
    await assert.rejects(artists.latest(ARTIST), UnreadableAnswer)
    await assert.rejects(artists.readPage(ARTIST, undefined), UnreadableAnswer)
})
