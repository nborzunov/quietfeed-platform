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
import {
    type Answer,
    olderPages,
    recorded,
    siteSources,
} from "../../test/support/siteReplay.js"
import { UnreadableAnswer } from "../platforms/readAnswer.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { TwitchChannels } from "./twitchChannels.js"

const CHANNEL = "https://api.twitch.tv/helix/users?id=12826"
const IDS = ["2960555530", "2955843011", "2947296751", "2931942986"].map(
    (id) => `twitch:${id}`,
)

type Asked = { login?: string; id?: string; first?: number }

/** Twitch as recorded; `over` answers its API first, `page` is its site. */
function twitch(
    over: (asked: Asked, clientId: string | null) => Answer | undefined = () =>
        undefined,
    page: () => Answer = () => recorded("twitch/page.html.txt"),
) {
    const asked: Asked[] = []
    const sources = siteSources((address, request) => {
        if (address.href === "https://www.twitch.tv/") return page()
        if (address.href !== "https://gql.twitch.tv/gql") return undefined
        assert.equal(request?.method, "POST")
        const { variables } = JSON.parse(String(request.body)) as {
            variables: Asked
        }
        asked.push(variables)
        const clientId = new Headers(request.headers).get("client-id")
        const own = over(variables, clientId)
        if (own !== undefined) return own
        if (clientId !== "fixtureclientid") return { status: 400 }
        if (variables.login)
            return recorded(
                variables.login === "twitch"
                    ? "twitch/channel.json"
                    : "twitch/channel-missing.json",
            )
        return recorded(
            variables.id === "12826"
                ? "twitch/broadcasts.json"
                : "twitch/broadcasts-missing.json",
        )
    })
    return { sources, asked, channels: new TwitchChannels(sources) }
}

/** The recorded broadcasts with the newest one changed. */
function newest(change: Record<string, unknown>): string {
    const answer = JSON.parse(recorded("twitch/broadcasts.json")) as {
        data: { user: { videos: { edges: { node: object }[] } } }
    }
    Object.assign(answer.data.user.videos.edges[0]!.node, change)
    return JSON.stringify(answer)
}

test("every link to a channel becomes one Source link", async () => {
    const reader = new RssFeedFetcher(twitch().sources)
    for (const link of [
        "https://twitch.tv/twitch",
        "https://www.twitch.tv/Twitch/",
        "https://m.twitch.tv/twitch?desktop-redirect=true",
        "https://www.twitch.tv/twitch/videos?filter=archives&sort=time",
        "https://www.twitch.tv/twitch/about",
        CHANNEL,
    ])
        assert.equal(await reader.resolve(link), CHANNEL, link)
})

test("links that are no channel, and missing channels, say so", async () => {
    const { channels, sources } = twitch()
    for (const link of [
        "https://www.twitch.tv/videos/2960555530",
        "https://www.twitch.tv/twitch/clip/SomeClip-abc",
        "https://clips.twitch.tv/SomeClip-abc",
        "https://www.twitch.tv/directory",
        "https://www.twitch.tv/directory/category/chess",
        "https://www.twitch.tv/settings/profile",
        "https://www.twitch.tv/inventory",
        "https://www.twitch.tv/",
    ]) {
        assert.equal(channels.handles(new URL(link)), true, link)
        await assert.rejects(
            channels.resolve(new URL(link)),
            InvalidProfileLink,
            link,
        )
    }
    assert.deepEqual(sources.calls, [])
    await assert.rejects(
        channels.resolve(new URL("https://www.twitch.tv/nosuchuser_zz9988")),
        UnreadableProfile,
    )
    assert.equal(channels.handles(new URL("https://nottwitch.tv/a")), false)
})

test("a poll gives the channel and its past broadcasts as video Posts", async () => {
    const feed = await twitch().channels.latest(CHANNEL)
    assert.equal(feed.title, "Twitch")
    assert.equal(feed.kind, "video")
    assert.match(feed.imageUrl!, /-profile_image-300x300\.png$/)
    assert.deepEqual(
        feed.items.map((item) => item.id),
        IDS,
    )
    const [broadcast] = feed.items
    assert.match(broadcast!.title!, /^Patch Notes Ep51/)
    assert.equal(broadcast?.link, "https://www.twitch.tv/videos/2960555530")
    assert.equal(broadcast?.pubDate, "2026-12-16T18:55:20.000Z")
    assert.match(broadcast!.imageUrl!, /thumb0-640x360\.jpg$/)
})

test("a broadcast arrives once it has ended", async () => {
    const image = "https://vod-secure.twitch.tv/_404/404_processing_640x360.png"
    const live = { status: "RECORDING", previewThumbnailURL: image }
    const { channels } = twitch(() => newest(live))
    const ids = (await channels.latest(CHANNEL)).items.map((item) => item.id)
    assert.deepEqual(ids, IDS.slice(1))
    assert.deepEqual(
        await olderPages((cursor) => channels.readPage(CHANNEL, cursor)),
        [IDS.slice(1)],
    )

    // Just ended: its picture may still be Twitch's stand-in.
    const ended = twitch(() => newest({ ...live, status: "RECORDED" }))
    const [post] = (await ended.channels.latest(CHANNEL)).items
    assert.equal(post?.id, IDS[0])
    assert.equal(post?.imageUrl, undefined)
})

test("older Posts are the one page Twitch gives, with the ids polls give", async () => {
    const { channels, asked } = twitch()
    assert.deepEqual(
        await olderPages((cursor) => channels.readPage(CHANNEL, cursor)),
        [IDS],
    )
    assert.equal(asked[0]?.first, 100)
    await assert.rejects(
        channels.readPage(CHANNEL, "2955843011|31492"),
        InvalidOlderPostsCursor,
    )
})

test("a channel without broadcasts is an empty Source", async () => {
    const { channels } = twitch(() => recorded("twitch/broadcasts-empty.json"))
    const feed = await channels.latest(CHANNEL)
    assert.equal(feed.title, "ESL_CSGO")
    assert.deepEqual(feed.items, [])
    assert.deepEqual(await channels.readPage(CHANNEL, undefined), { items: [] })
})

test("the site's client id is found once, and again when it is retired", async () => {
    let current = "old"
    const { sources, channels } = twitch(
        (_, clientId) =>
            clientId === current
                ? recorded("twitch/broadcasts.json")
                : { status: 400 },
        () =>
            recorded("twitch/page.html.txt").replace(
                "fixtureclientid",
                current,
            ),
    )
    const pages = () =>
        sources.calls.filter((address) => address.endsWith(".tv/")).length
    await channels.latest(CHANNEL)
    await channels.latest(CHANNEL)
    assert.equal(pages(), 1)
    current = "new"
    assert.equal((await channels.latest(CHANNEL)).items.length, 4)
    assert.equal(pages(), 2)
})

test("a closed channel is that Source's failure", async () => {
    const gone = "https://api.twitch.tv/helix/users?id=99999999999"
    const { channels } = twitch()
    for (const read of [
        channels.latest(gone),
        channels.readPage(gone, undefined),
    ])
        await assert.rejects(
            read,
            (error: SourceUnavailable) =>
                error.removed && faultOf(error) === "source",
        )
})

test("a refusal or a changed answer of the shared API is no Source's failure", async () => {
    const ours = (error: SourceUnavailable) =>
        error instanceof SourceUnavailable &&
        !error.removed &&
        faultOf(error) === "ours"
    for (const answer of [
        { status: 400 },
        { status: 403 },
        { status: 404 },
        { status: 500 },
        "<html></html>",
        "{}",
        '{"errors":[{"message":"service error"}],"data":{"user":null}}',
        recorded("twitch/broadcasts-refused.json"),
    ])
        await assert.rejects(
            twitch(() => answer).channels.latest(CHANNEL),
            ours,
        )
    await assert.rejects(
        twitch(() => '{"data":{"user":{"videos":null}}}').channels.latest(
            CHANNEL,
        ),
        SourceUnavailable,
    )
    for (const page of [{ status: 404 }, "<html></html>"])
        await assert.rejects(
            twitch(undefined, () => page).channels.latest(CHANNEL),
            ours,
        )
    await assert.rejects(
        twitch(() => ({
            status: 429,
            headers: { "retry-after": "600" },
        })).channels.latest(CHANNEL),
        (error: SourceUnavailable) =>
            ours(error) && error.retryAt! > Date.now(),
    )
})

test("broadcasts missing from an answer are no Source's failure", async () => {
    for (const videos of ["null", "{}", '{"edges":{}}', '"none"'])
        await assert.rejects(
            twitch(
                () => `{"data":{"user":{"videos":${videos}}}}`,
            ).channels.latest(CHANNEL),
            (error: SourceUnavailable) =>
                error instanceof SourceUnavailable && faultOf(error) === "ours",
            videos,
        )
})

test("entries without a usable broadcast are left out", async () => {
    const good = {
        id: "1",
        title: "Good",
        status: "RECORDED",
        publishedAt: "2026-12-16T18:55:20Z",
    }
    const odd = [
        null,
        "edge",
        {},
        { node: null },
        { node: "broadcast" },
        { node: { ...good, id: null } },
        { node: { ...good, id: {} } },
        { node: { ...good, status: null } },
        { node: { ...good, publishedAt: null } },
        { node: { ...good, publishedAt: "soon" } },
        { node: { ...good, publishedAt: {} } },
    ]
    const user = {
        displayName: 7,
        profileImageURL: 7,
        videos: {
            edges: [
                ...odd,
                { node: { ...good, title: 7, previewThumbnailURL: 7 } },
            ],
        },
    }
    const { channels } = twitch(() => JSON.stringify({ data: { user } }))
    const feed = await channels.latest(CHANNEL)
    assert.deepEqual(
        feed.items.map((item) => item.id),
        ["twitch:1"],
    )
    assert.equal(feed.title, undefined)
    assert.equal(feed.imageUrl, undefined)
    assert.equal(feed.items[0]?.imageUrl, undefined)
})

test("answers of the wrong shape are no Source's failure", async () => {
    for (const answer of [
        "null",
        "[]",
        '"text"',
        '{"data":null}',
        '{"data":{"user":7}}',
        '{"data":{"user":[]}}',
        '{"data":{"user":{"videos":[]}}}',
    ])
        await assert.rejects(
            twitch(() => answer).channels.latest(CHANNEL),
            (error: SourceUnavailable) =>
                error instanceof SourceUnavailable && faultOf(error) === "ours",
            answer,
        )
})

test("a refused search for the client id is repeated once", async () => {
    for (const status of [401, 403]) {
        let refusals = 1
        const page = () =>
            refusals-- > 0 ? { status } : recorded("twitch/page.html.txt")
        const { channels } = twitch(undefined, page)
        assert.equal((await channels.latest(CHANNEL)).items.length, 4)

        const blocked = twitch(undefined, () => ({ status }))
        await assert.rejects(
            blocked.channels.latest(CHANNEL),
            (error: SourceUnavailable) => faultOf(error) === "ours",
        )
        assert.equal(blocked.sources.calls.length, 2)
    }
})

test("broadcasts that are all unreadable are a failure, not an empty Source", async () => {
    const answer = (...nodes: object[]) =>
        twitch(() =>
            JSON.stringify({
                data: {
                    user: {
                        videos: { edges: nodes.map((node) => ({ node })) },
                    },
                },
            }),
        ).channels
    await assert.rejects(
        answer({ videoId: "1", state: "RECORDED" }).latest(CHANNEL),
        UnreadableAnswer,
    )
    const live = await answer({ id: "1", status: "RECORDING" }).latest(CHANNEL)
    assert.deepEqual(live.items, [])
})
