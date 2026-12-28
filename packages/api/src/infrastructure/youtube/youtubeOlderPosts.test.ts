import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import { YouTubeApiError, YouTubeOlderPosts } from "./youtubeOlderPosts.js"
import { fetchYoutubeFeed } from "./youtubeFeed.js"

const CHANNEL_ID = "UCQXaIyeRqHjK9EK41b8J3yQ"
const RSS_LINK = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`
const KEY = "test-key-never-logged"

function recorded(name: string): unknown {
    return JSON.parse(
        readFileSync(new URL(`./responses/${name}`, import.meta.url), "utf8"),
    )
}

type RecordedItem = {
    snippet: { title: string; description: string }
    contentDetails: { videoId: string; videoPublishedAt?: string }
}
const pageItems = (name: string) =>
    (recorded(name) as { items: RecordedItem[] }).items

/** Replays recorded responses by API resource and page token; records the URLs asked for. */
function replay(
    routes: Record<string, { status?: number; body: unknown }>,
): typeof fetch & { urls: URL[] } {
    const urls: URL[] = []
    const fetchApi = async (input: string | URL | Request) => {
        const url = new URL(input instanceof Request ? input.url : input)
        urls.push(url)
        const resource = url.pathname.split("/").at(-1)!
        const token = url.searchParams.get("pageToken")
        const route = routes[token ? `${resource}:${token}` : resource]
        if (!route) throw new Error(`No recorded response for ${url.pathname}`)
        return new Response(JSON.stringify(route.body), {
            status: route.status ?? 200,
            headers: { "content-type": "application/json" },
        })
    }
    return Object.assign(fetchApi, { urls }) as typeof fetch & { urls: URL[] }
}

const pageOne = recorded("playlist-page-1.json") as { nextPageToken?: string }

function recordedChannel() {
    return replay({
        channels: { body: recorded("channels.json") },
        playlistItems: { body: recorded("playlist-page-1.json") },
        ...(pageOne.nextPageToken
            ? {
                  [`playlistItems:${pageOne.nextPageToken}`]: {
                      body: recorded("playlist-page-2.json"),
                  },
              }
            : {}),
    })
}

test("the first page comes from the channel's uploads playlist, 50 at a time, with exact publish dates", async () => {
    const fetchApi = recordedChannel()
    const reader = new YouTubeOlderPosts(KEY, fetchApi)

    const page = await reader.readPage(RSS_LINK, undefined)

    const [channels, playlist] = fetchApi.urls
    assert.equal(channels?.pathname, "/youtube/v3/channels")
    assert.equal(channels?.searchParams.get("id"), CHANNEL_ID)
    assert.equal(playlist?.pathname, "/youtube/v3/playlistItems")
    assert.equal(
        playlist?.searchParams.get("playlistId"),
        (
            recorded("channels.json") as {
                items: {
                    contentDetails: { relatedPlaylists: { uploads: string } }
                }[]
            }
        ).items[0]!.contentDetails.relatedPlaylists.uploads,
    )
    assert.equal(playlist?.searchParams.get("maxResults"), "50")
    assert.equal(playlist?.searchParams.get("key"), KEY)

    const published = pageItems("playlist-page-1.json").filter(
        (item) => item.contentDetails.videoPublishedAt,
    )
    assert.ok(published.length > 0)
    assert.deepEqual(
        page.items.map((item) => [item.id, item.pubDate, item.title]),
        published.map((item) => [
            item.contentDetails.videoId,
            item.contentDetails.videoPublishedAt,
            item.snippet.title.trim(),
        ]),
    )
    assert.ok(page.next)
})

test("private and deleted videos, which have no publish date, are skipped", async () => {
    const page = await new YouTubeOlderPosts(KEY, recordedChannel()).readPage(
        RSS_LINK,
        undefined,
    )
    const hidden = pageItems("playlist-page-1.json").filter(
        (item) => !item.contentDetails.videoPublishedAt,
    )
    for (const item of hidden)
        assert.ok(
            !page.items.some(
                (entry) => entry.id === item.contentDetails.videoId,
            ),
        )
})

test("the cursor resumes on the next page and the last page has none", async () => {
    const fetchApi = recordedChannel()
    const reader = new YouTubeOlderPosts(KEY, fetchApi)
    const first = await reader.readPage(RSS_LINK, undefined)

    const second = await reader.readPage(RSS_LINK, first.next)

    assert.equal(fetchApi.urls.length, 3)
    assert.equal(
        fetchApi.urls[2]?.searchParams.get("pageToken"),
        pageOne.nextPageToken,
    )
    assert.deepEqual(
        second.items.map((item) => item.id),
        pageItems("playlist-page-2.json").map(
            (item) => item.contentDetails.videoId,
        ),
    )
    assert.equal(second.next, undefined)
})

async function secondPageCursor() {
    const first = (
        await new YouTubeOlderPosts(KEY, recordedChannel()).readPage(
            RSS_LINK,
            undefined,
        )
    ).next
    assert.ok(pageOne.nextPageToken && first)
    return first
}

test("a page that repeats the token it was asked for is the last: the load cannot loop for good (#77)", async () => {
    const first = await secondPageCursor()
    const repeating = replay({
        [`playlistItems:${pageOne.nextPageToken}`]: {
            body: {
                ...(recorded("playlist-page-2.json") as object),
                nextPageToken: pageOne.nextPageToken,
            },
        },
    })
    const repeated = await new YouTubeOlderPosts(KEY, repeating).readPage(
        RSS_LINK,
        first,
    )
    assert.ok(repeated.items.length > 0)
    assert.equal(repeated.next, undefined)
})

test("an empty page with a fresh token carries on, so a run of removed uploads drops no history; three empty pages in a row end the load (#77)", async () => {
    let cursor: string | undefined = await secondPageCursor()
    const tokens = [pageOne.nextPageToken!, "E1", "E2", "E3"]
    const empties = replay(
        Object.fromEntries(
            tokens
                .slice(0, 3)
                .map((token, index) => [
                    `playlistItems:${token}`,
                    { body: { items: [], nextPageToken: tokens[index + 1] } },
                ]),
        ),
    )
    const reader = new YouTubeOlderPosts(KEY, empties)
    const nexts: (string | undefined)[] = []
    for (let page = 0; page < 3; page++) {
        const read = await reader.readPage(RSS_LINK, cursor)
        assert.deepEqual(read.items, [])
        nexts.push(read.next)
        cursor = read.next
    }
    assert.ok(nexts[0] && nexts[1])
    assert.equal(nexts[2], undefined)

    // A page with videos after an empty one resets the run.
    const recovering = replay({
        "playlistItems:E1": { body: recorded("playlist-page-2.json") },
    })
    const afterOne = JSON.parse(nexts[0]!) as { pageToken: string }
    assert.equal(afterOne.pageToken, "E1")
    const page = await new YouTubeOlderPosts(KEY, recovering).readPage(
        RSS_LINK,
        nexts[0],
    )
    assert.ok(page.items.length > 0)
})

test("a loaded video has the id, link and thumbnail polling gives the same video", async () => {
    const [video] = pageItems("playlist-page-1.json")
    const id = video!.contentDetails.videoId
    const feed = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <title>Channel</title>
  <entry>
    <id>yt:video:${id}</id>
    <yt:videoId>${id}</yt:videoId>
    <title>Title</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=${id}"/>
    <published>${video!.contentDetails.videoPublishedAt}</published>
  </entry>
</feed>`
    const polled = await fetchYoutubeFeed(
        RSS_LINK,
        async () => new Response(feed),
        "https://yt3.googleusercontent.com/avatar",
    )
    const page = await new YouTubeOlderPosts(KEY, recordedChannel()).readPage(
        RSS_LINK,
        undefined,
    )
    const loaded = page.items.find((item) => item.id === id)
    const [fromFeed] = polled.items
    assert.equal(loaded?.id, fromFeed?.id)
    assert.equal(loaded?.link, fromFeed?.link)
    assert.equal(loaded?.imageUrl, fromFeed?.imageUrl)
    assert.equal(Date.parse(loaded!.pubDate), Date.parse(fromFeed!.pubDate))
})

test("a deleted channel reads as a last, empty page", async () => {
    const missing = new YouTubeOlderPosts(
        KEY,
        replay({ channels: { body: recorded("channel-missing.json") } }),
    )
    assert.deepEqual(await missing.readPage(RSS_LINK, undefined), { items: [] })

    const gone = new YouTubeOlderPosts(
        KEY,
        replay({
            channels: { body: recorded("channels.json") },
            playlistItems: {
                status: 404,
                body: recorded("playlist-not-found.json"),
            },
        }),
    )
    assert.deepEqual(await gone.readPage(RSS_LINK, undefined), { items: [] })
})

test("quota and other API errors throw for the job to retry, without the key", async () => {
    const reader = new YouTubeOlderPosts(
        KEY,
        replay({
            channels: { body: recorded("channels.json") },
            playlistItems: {
                status: 403,
                body: recorded("quota-exceeded.json"),
            },
        }),
    )
    await assert.rejects(reader.readPage(RSS_LINK, undefined), (error) => {
        assert.ok(error instanceof YouTubeApiError)
        assert.equal(error.status, 403)
        assert.equal(error.reason, "quotaExceeded")
        assert.ok(!error.message.includes(KEY))
        return true
    })

    const offline = new YouTubeOlderPosts(KEY, (async () => {
        throw new TypeError(`fetch failed for https://x/?key=${KEY}`)
    }) as typeof fetch)
    await assert.rejects(offline.readPage(RSS_LINK, undefined), (error) => {
        assert.ok(error instanceof YouTubeApiError)
        assert.ok(!error.message.includes(KEY))
        return true
    })
})

test("a cursor it cannot read is refused, not retried as a provider failure", async () => {
    const reader = new YouTubeOlderPosts(KEY, recordedChannel())
    await assert.rejects(
        reader.readPage(RSS_LINK, "not json"),
        InvalidOlderPostsCursor,
    )
    await assert.rejects(
        reader.readPage(RSS_LINK, "{}"),
        InvalidOlderPostsCursor,
    )
})

test("a shutdown aborts the request as an abort, not a provider failure", async () => {
    const controller = new AbortController()
    const reader = new YouTubeOlderPosts(KEY, (async (
        _input: unknown,
        init?: RequestInit,
    ) => {
        controller.abort(new Error("shutting down"))
        throw init?.signal?.reason ?? new Error("aborted")
    }) as typeof fetch)
    await assert.rejects(
        reader.readPage(RSS_LINK, undefined, { signal: controller.signal }),
        (error) => {
            assert.ok(!(error instanceof YouTubeApiError))
            return true
        },
    )
})

test("a playlist's own videos load without asking for a channel, under the ids polling gives", async () => {
    const list = "PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab"
    const fetchApi = recordedChannel()
    const page = await new YouTubeOlderPosts(KEY, fetchApi).readPage(
        `https://www.youtube.com/feeds/videos.xml?playlist_id=${list}`,
        undefined,
    )
    assert.deepEqual(
        fetchApi.urls.map((url) => [
            url.pathname,
            url.searchParams.get("playlistId"),
        ]),
        [["/youtube/v3/playlistItems", list]],
    )
    const [first] = pageItems("playlist-page-1.json")
    assert.equal(
        page.items[0]?.id,
        `youtube:${list}/${first!.contentDetails.videoId}`,
    )
})
