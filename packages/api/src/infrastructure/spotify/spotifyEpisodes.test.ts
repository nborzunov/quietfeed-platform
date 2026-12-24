import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import {
    failOlderPosts,
    loadOlderPostsPage,
    type OlderPostsDeps,
    type OlderPostsPageJob,
} from "../../application/sources/olderPosts.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import { Source, UnreadableSpotifyShow } from "../../domain/sources/source.js"
import { SourceHistory } from "../../domain/sources/sourceHistory.js"
import { testStorage } from "../../test/support/testStorage.js"
import {
    CREDENTIALS,
    recorded,
    recordedShow,
    type Reply,
    SHOW_ID,
    SHOW_LINK,
} from "../../test/support/spotifyReplay.js"
import { olderPostsReaders } from "../history/olderPostsReaders.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { SpotifyApi, SpotifyApiError } from "./spotifyApi.js"
import { SpotifyOlderPosts } from "./spotifyEpisodes.js"
import { featuresOff } from "../../test/support/featuresOff.js"

type RecordedEpisode = {
    id: string
    name: string
    description: string
    release_date: string
    images: { url: string }[]
}
type RecordedPage = { items: (RecordedEpisode | null)[]; total: number }

const pageOne = recorded<RecordedPage>("episodes-page-1.json")
const pageTwo = recorded<RecordedPage>("episodes-page-2.json")
const episodesOf = (page: RecordedPage) =>
    page.items.filter((item): item is RecordedEpisode => item !== null)

function reader(fetchApi = recordedShow()) {
    return new SpotifyOlderPosts(new SpotifyApi(CREDENTIALS, fetchApi))
}

test("older episodes are read 50 per page with the offset as the cursor, until the last page", async () => {
    const fetchApi = recordedShow()
    const older = reader(fetchApi)

    const first = await older.readPage(SHOW_LINK, undefined)
    assert.equal(first.items.length, 50)
    assert.equal(first.next, "50")
    assert.deepEqual(
        first.items.map((item) => item.id),
        episodesOf(pageOne).map((episode) => episode.id),
    )

    const last = await older.readPage(SHOW_LINK, first.next)
    assert.equal(last.next, undefined)
    assert.deepEqual(
        last.items.map((item) => item.id),
        episodesOf(pageTwo).map((episode) => episode.id),
    )
    assert.deepEqual(
        fetchApi.calls
            .filter((call) => call.route !== "token")
            .map((call) => call.url.searchParams.get("offset")),
        ["0", "50"],
    )
})

test("an episode Spotify lists as null is skipped; the next offset still counts it", async () => {
    assert.ok(pageTwo.items.includes(null))
    const last = await reader().readPage(SHOW_LINK, "50")
    assert.equal(last.items.length, pageTwo.items.length - 1)
})

test("a loaded episode has its title, link, release date, artwork and description", async () => {
    const page = await reader().readPage(SHOW_LINK, undefined)
    const [episode] = episodesOf(pageOne)
    assert.deepEqual(page.items[0], {
        id: episode!.id,
        title: episode!.name,
        link: `https://open.spotify.com/episode/${episode!.id}`,
        pubDate: `${episode!.release_date}T12:00:00.000Z`,
        content: episode!.description,
        contentSnippet: episode!.description,
        summary: episode!.description,
        imageUrl: episode!.images[0]!.url,
    })
    // A release date known only to the month is the first of that month.
    const last = await reader().readPage(SHOW_LINK, "50")
    assert.equal(last.items.at(-1)?.pubDate, "2025-03-01T12:00:00.000Z")
})

test("a release date stays the same between reads", async () => {
    const first = await reader().readPage(SHOW_LINK, undefined)
    const again = await reader().readPage(SHOW_LINK, undefined)
    assert.deepEqual(
        first.items.map((item) => item.pubDate),
        again.items.map((item) => item.pubDate),
    )
})

test("an older episode without artwork gets the show's, as polling gives it", async () => {
    const bare = structuredClone(pageOne)
    bare.items[1]!.images = []
    const fetchApi = recordedShow({ "episodes:0": { body: bare } })
    const page = await reader(fetchApi).readPage(SHOW_LINK, undefined)
    const showImage = recorded<{ images: { url: string }[] }>("show.json")
        .images[0]!.url
    assert.equal(page.items[1]?.imageUrl, showImage)
    assert.equal(
        page.items[0]?.imageUrl,
        episodesOf(pageOne)[0]!.images[0]!.url,
    )
    // A show request that fails fails the page, so the job retries it.
    await assert.rejects(
        reader(
            recordedShow({
                "episodes:0": { body: bare },
                show: { status: 500, body: {} },
            }),
        ).readPage(SHOW_LINK, undefined),
        SpotifyApiError,
    )
    // Pages whose episodes all have artwork never ask for the show, and
    // the artwork is read once an hour.
    const older = reader(fetchApi)
    await older.readPage(SHOW_LINK, "50")
    await older.readPage(SHOW_LINK, undefined)
    await older.readPage(SHOW_LINK, undefined)
    // One for the first reader above, one for this one.
    assert.equal(
        fetchApi.calls.filter((call) => call.route === "show").length,
        2,
    )
})

test("episodes keep the ids and links the show's web page gave them", async () => {
    const [episode] = episodesOf(pageOne)
    const state = {
        entities: {
            items: {
                [`spotify:show:${SHOW_ID}`]: {
                    name: "The Idea Roastery",
                    pages: {
                        items: [
                            {
                                entity: {
                                    data: {
                                        id: episode!.id,
                                        name: episode!.name,
                                        description: episode!.description,
                                        releaseDate: {
                                            isoString: `${episode!.release_date}T08:58:00Z`,
                                        },
                                    },
                                },
                            },
                        ],
                    },
                },
            },
        },
    }
    const encoded = Buffer.from(JSON.stringify(state)).toString("base64")
    const fromPage = await new RssFeedFetcher(
        async () =>
            new Response(`<script id="initialState">${encoded}</script>`),
    ).fetch(SHOW_LINK)
    const fromApi = await new RssFeedFetcher(
        async () => {
            throw new Error("the web page is not read with credentials")
        },
        undefined,
        new SpotifyApi(CREDENTIALS, recordedShow()),
    ).fetch(SHOW_LINK)
    const older = await reader().readPage(SHOW_LINK, undefined)

    const polledByPage = fromPage.items[0]!
    for (const item of [fromApi.items[0]!, older.items[0]!]) {
        assert.equal(item.id, polledByPage.id)
        assert.equal(item.link, polledByPage.link)
        assert.equal(item.title, polledByPage.title)
    }
})

test("with credentials, polling reads the first page of the episodes endpoint, not the web page", async () => {
    const fetchApi = recordedShow()
    const feeds = new RssFeedFetcher(
        async () => {
            throw new Error("the web page is not read with credentials")
        },
        undefined,
        new SpotifyApi(CREDENTIALS, fetchApi),
    )
    const feed = await feeds.fetch(SHOW_LINK)
    assert.equal(feed.kind, "podcast")
    assert.equal(feed.title, "The Idea Roastery")
    assert.equal(
        feed.imageUrl,
        recorded<{ images: { url: string }[] }>("show.json").images[0]!.url,
    )
    assert.deepEqual(
        feed.items.map((item) => item.id),
        episodesOf(pageOne).map((episode) => episode.id),
    )
    assert.deepEqual(fetchApi.calls.map((call) => call.route).sort(), [
        "episodes:0",
        "show",
        "token",
    ])
})

test("without credentials, polling keeps reading the show's web page", async () => {
    const pages: string[] = []
    const feeds = new RssFeedFetcher(async (input) => {
        pages.push(String(input instanceof Request ? input.url : input))
        return new Response("<html></html>")
    })
    await assert.rejects(feeds.fetch(SHOW_LINK))
    assert.deepEqual(pages, [SHOW_LINK])
})

test("polling a rate-limited show backs off until Retry-After", async () => {
    const limited = new RssFeedFetcher(
        undefined,
        undefined,
        new SpotifyApi(
            CREDENTIALS,
            recordedShow({
                "episodes:0": {
                    status: 429,
                    body: recorded("rate-limited.json"),
                    headers: { "retry-after": "7" },
                },
            }),
        ),
    )
    const before = Date.now()
    await assert.rejects(limited.fetch(SHOW_LINK), (error) => {
        assert.ok(error instanceof SpotifyApiError)
        assert.ok(error.retryAt! >= before + 7_000)
        return true
    })
})

test("the show's artwork for older episodes is read again after an hour", async () => {
    const bare = structuredClone(pageOne)
    bare.items[1]!.images = []
    const fetchApi = recordedShow({ "episodes:0": { body: bare } })
    let now = 0
    const older = new SpotifyOlderPosts(
        new SpotifyApi(CREDENTIALS, fetchApi),
        () => now,
    )
    const showRequests = () =>
        fetchApi.calls.filter((call) => call.route === "show").length
    await older.readPage(SHOW_LINK, undefined)
    now = 3_600_000 - 1
    await older.readPage(SHOW_LINK, undefined)
    assert.equal(showRequests(), 1)
    now = 3_600_000
    await older.readPage(SHOW_LINK, undefined)
    assert.equal(showRequests(), 2)
})

test("a show the API lacks in the market, or refused credentials, fall back to the web page", async () => {
    const cases: Record<string, Reply>[] = [
        { show: { status: 404, body: recorded("not-found.json") } },
        {
            token: {
                status: 400,
                body: recorded("token-invalid-client.json"),
            },
        },
    ]
    for (const routes of cases) {
        const pages: string[] = []
        const errors: string[] = []
        const fetchApi = recordedShow(routes)
        const feeds = new RssFeedFetcher(
            async (input) => {
                pages.push(String(input instanceof Request ? input.url : input))
                return new Response("<html></html>")
            },
            undefined,
            new SpotifyApi(CREDENTIALS, fetchApi, Date.now, {
                error: (message) => errors.push(message),
            }),
        )
        await assert.rejects(feeds.fetch(SHOW_LINK), UnreadableSpotifyShow)
        await assert.rejects(feeds.fetch(SHOW_LINK), UnreadableSpotifyShow)
        assert.deepEqual(pages, [SHOW_LINK, SHOW_LINK])
        if ("token" in routes) {
            // Refused credentials are logged once and not asked again for a minute.
            assert.equal(errors.length, 1)
            assert.equal(
                fetchApi.calls.filter((call) => call.route === "token").length,
                1,
            )
        }
    }
})

test("a show Spotify no longer has reads as a last, empty page", async () => {
    const page = await reader(
        recordedShow({
            "episodes:0": { status: 404, body: recorded("not-found.json") },
        }),
    ).readPage(SHOW_LINK, undefined)
    assert.deepEqual(page, { items: [] })
})

test("a cursor that is not an offset is refused, not retried as a provider failure", async () => {
    for (const cursor of ["", "abc", "-5", "1.5", '{"offset":50}'])
        await assert.rejects(
            reader().readPage(SHOW_LINK, cursor),
            InvalidOlderPostsCursor,
        )
})

test("without credentials a show loads nothing older, and that is logged once", () => {
    const warnings: string[] = []
    const readers = olderPostsReaders({
        youtubeApiKey: undefined,
        spotify: undefined,
        log: { warn: (_details, message) => warnings.push(message) },
    })
    assert.equal(readers.readerFor(SHOW_LINK), undefined)
    assert.equal(readers.readerFor(SHOW_LINK), undefined)
    assert.deepEqual(warnings, [
        "SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not set: Spotify shows do not load older Posts",
    ])

    const configured = olderPostsReaders({
        youtubeApiKey: undefined,
        spotify: new SpotifyApi(CREDENTIALS, recordedShow()),
        log: { warn: (_details, message) => warnings.push(message) },
    })
    assert.ok(configured.readerFor(SHOW_LINK) instanceof SpotifyOlderPosts)
})

/** A first Subscription's load of the recorded show, through the older-Posts machinery. */
async function load(fetchApi: typeof fetch) {
    const startedAt = new Date("2026-12-08T12:00:00Z")
    const store = await testStorage({
        sources: [new Source({ rssLink: SHOW_LINK, lastFetchAt: startedAt })],
        sourceHistories: [SourceHistory.start(SHOW_LINK, startedAt)],
    })
    const queued: OlderPostsPageJob[] = [
        { rssLink: SHOW_LINK, load: startedAt.getTime(), page: 0 },
    ]
    const quiet = { debug() {}, info() {}, warn() {}, error() {} }
    const deps: OlderPostsDeps = {
        histories: store.sourceHistories,
        posts: store.posts,
        readers: olderPostsReaders({
            youtubeApiKey: undefined,
            spotify: new SpotifyApi(CREDENTIALS, fetchApi),
            log: quiet,
        }),
        queue: {
            async enqueuePage(page) {
                queued.push(page)
            },
            async hurryPage() {},
            async pageFailed() {
                return false
            },
        },
        transaction: store.transaction,
        images: featuresOff.images,
        events: featuresOff.events,
        log: quiet,
        now: () => startedAt,
    }
    return { store, queued, deps }
}

test("subscribing loads the whole show page by page, as read Posts of the show", async () => {
    const { store, queued, deps } = await load(recordedShow())
    while (queued.length > 0) await loadOlderPostsPage(queued.shift()!, deps)

    const history = await store.sourceHistories.find(SHOW_LINK)
    assert.equal(history?.state, "complete")
    const stored = await store.posts.listByLink(SHOW_LINK)
    assert.equal(
        stored.length,
        episodesOf(pageOne).length + episodesOf(pageTwo).length,
    )
    assert.equal(history?.loaded, stored.length)
})

test("a rate limit goes through the page job's retries, then the load's failed state", async () => {
    const { store, queued, deps } = await load(
        recordedShow({
            "episodes:50": {
                status: 429,
                body: recorded("rate-limited.json"),
                headers: { "retry-after": "30" },
            },
        }),
    )
    await loadOlderPostsPage(queued.shift()!, deps)
    const second = queued.shift()!
    // The job retries a thrown page with its backoff ...
    await assert.rejects(loadOlderPostsPage(second, deps), SpotifyApiError)
    assert.equal(
        (await store.sourceHistories.find(SHOW_LINK))?.state,
        "loading",
    )
    // ... and its last attempt ends the load as failed, keeping the first page.
    await failOlderPosts(second, "Spotify Web API 429 rate limited", deps)
    const history = await store.sourceHistories.find(SHOW_LINK)
    assert.equal(history?.state, "failed")
    assert.equal(history?.cursor, "50")
    assert.equal(
        (await store.posts.listByLink(SHOW_LINK)).length,
        episodesOf(pageOne).length,
    )
})
