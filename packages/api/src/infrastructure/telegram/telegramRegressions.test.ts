/** Findings of the reviews of #87, each as the failure it described. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { refreshSource } from "../../application/sources/refreshSource.js"
import {
    SourceUnavailable,
    UNREACHABLE_AFTER_FAILURES,
} from "../../domain/sources/refreshPolicy.js"
import { PrivateProfile, Source } from "../../domain/sources/source.js"
import { memoryRepositories } from "../../test/support/memoryRepositories.js"
import {
    CHANNEL_LINK,
    message,
    type Page,
    previewPage,
    recordedPage,
    said,
    telegramSources,
} from "../../test/support/telegramReplay.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { TelegramChannels } from "./telegramChannels.js"

const HOUR = 60 * 60 * 1000

/**
 * A channel with a message every 20 minutes until `at`, 20 on a page, whose
 * older pages answer `older` instead when it is given.
 */
function channelAt(at: Date, older?: Page) {
    const newest = Math.floor(at.getTime() / (20 * 60_000))
    const page = (before: number) =>
        previewPage(
            Array.from({ length: 20 }, (_, index) =>
                message(said(`Message ${before - 20 + index}`), {
                    number: before - 20 + index,
                    at: new Date(
                        (before - 20 + index) * 20 * 60_000,
                    ).toISOString(),
                }),
            ).join(""),
            before - 20,
        )
    const pages: Record<string, Page> = { [CHANNEL_LINK]: page(newest + 1) }
    for (let n = 1; n < 30; n++) {
        const before = newest + 1 - 20 * n
        pages[`${CHANNEL_LINK}?before=${before}`] = older ?? page(before)
    }
    return telegramSources(pages)
}

/** Polls the channel at each time and gives the numbers of its stored Posts. */
async function pollAt(times: { at: Date; older?: Page; down?: boolean }[]) {
    const first = times[0]!.at
    const store = memoryRepositories({
        sources: [new Source({ rssLink: CHANNEL_LINK, lastFetchAt: first })],
    })
    for (const { at, older, down } of times) {
        const sources = down
            ? telegramSources({ [CHANNEL_LINK]: { status: 503 } })
            : channelAt(at, older)
        const channels = new TelegramChannels(sources, () => at.getTime())
        await refreshSource(
            CHANNEL_LINK,
            {
                ...store,
                feeds: {
                    fetch: (link, options) => channels.latest(link, options),
                },
            },
            "automatic",
            at,
        ).catch(() => {})
    }
    return (await store.posts.listByLink(CHANNEL_LINK))
        .map((post) => Number(post.id.split("/")[1]))
        .sort((a, b) => a - b)
}

const START = new Date("2026-12-01T09:00:00Z")
const after = (hours: number) => new Date(START.getTime() + hours * HOUR)

function assertNoGap(numbers: number[]) {
    assert.equal(numbers.at(-1)! - numbers[0]! + 1, numbers.length)
}

test("a poll after an outage reads back to the last one that worked", async () => {
    assertNoGap(
        await pollAt([
            { at: START },
            { at: after(10), down: true },
            { at: after(30) },
        ]),
    )
})

test("a poll that was cut short is made up for by the next complete one", async () => {
    assertNoGap(
        await pollAt([
            { at: START },
            { at: after(11), older: { status: 503 } },
            { at: after(24) },
        ]),
    )
})

test("a channel that turns its preview off becomes unreachable", async () => {
    const store = memoryRepositories({
        sources: [
            new Source({
                rssLink: CHANNEL_LINK,
                lastFetchAt: START,
                refreshState: {
                    automaticFailures: UNREACHABLE_AFTER_FAILURES - 1,
                },
            }),
        ],
    })
    const feeds = new RssFeedFetcher(
        telegramSources({
            [CHANNEL_LINK]: {
                status: 302,
                headers: { location: "https://t.me/telegram" },
            },
            "https://t.me/telegram": recordedPage("profile-channel"),
        }),
    )
    await assert.rejects(
        refreshSource(
            CHANNEL_LINK,
            { ...store, feeds },
            "automatic",
            after(24),
        ),
        PrivateProfile,
    )
    const source = await store.sources.findByLink(CHANNEL_LINK)
    assert.equal(source?.refresh.unreachable, true)
})

test("messages the reader no longer recognises are a failure, not an empty channel", async () => {
    const renamed = recordedPage("channel-1").replaceAll(
        /tgme_widget_message(?=[ "])/g,
        "tgme_post",
    )
    const channels = new TelegramChannels(
        telegramSources({ [CHANNEL_LINK]: renamed }),
    )
    await assert.rejects(channels.latest(CHANNEL_LINK), SourceUnavailable)
    await assert.rejects(
        channels.readPage(CHANNEL_LINK, undefined),
        SourceUnavailable,
    )
})

test("a channel's second name leads to the Source under its main name", async () => {
    // The page repeats the name it was asked for; its messages have the main one.
    const page = recordedPage("channel-1").replace(
        '<a href="https://t.me/telegram">@telegram</a>',
        '<a href="https://t.me/tgnews">@tgnews</a>',
    )
    const reader = new RssFeedFetcher(
        telegramSources({ "https://t.me/s/tgnews": page }),
    )
    assert.equal(await reader.resolve("https://t.me/tgnews"), CHANNEL_LINK)
})

test("a channel that changed its main name keeps the messages it forwards from itself", async () => {
    const forwarded = `<div class="tgme_widget_message_forwarded_from"><a class="tgme_widget_message_forwarded_from_name" href="https://t.me/telegram/7">News</a></div>`
    const link = "https://t.me/s/tgnews"
    const feed = await new RssFeedFetcher(
        telegramSources({
            [link]: previewPage(message(forwarded + said("Ours"))),
        }),
    ).fetch(link)
    assert.equal(feed.items[0]?.title, "Ours")
})
