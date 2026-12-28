/** Findings of the reviews of #87, each as the failure it described. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { refreshSource } from "../../application/sources/refreshSource.js"
import {
    SourceUnavailable,
    UNREACHABLE_AFTER_FAILURES,
} from "../../domain/sources/refreshPolicy.js"
import { PrivateProfile, Source } from "../../domain/sources/source.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { testStorage } from "../../test/support/testStorage.js"
import {
    CHANNEL_LINK,
    message,
    previewPage,
    recordedPage,
    said,
    telegramSources,
} from "../../test/support/telegramReplay.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { TelegramChannels } from "./telegramChannels.js"

const HOUR = 60 * 60 * 1000

/**
 * A channel with a message every 20 minutes until `at`, 20 on a page.
 */
function channelAt(at: Date) {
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
    return telegramSources({ [CHANNEL_LINK]: page(newest + 1) }, (address) => {
        const before = new URL(address).searchParams.get("before")
        return before ? page(Number(before)) : undefined
    })
}

const START = new Date("2026-12-01T09:00:00Z")
const after = (hours: number) => new Date(START.getTime() + hours * HOUR)

test("a channel that turns its preview off becomes unreachable", async () => {
    const store = await testStorage({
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
            { ...featuresOff, ...store, feeds },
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

test("a message without a date does not end a poll early", async () => {
    const undated = `<div class="tgme_widget_message" data-post="telegram/1">New</div>`
    const at = (hours: number) => after(hours).toISOString()
    const sources = telegramSources({
        [CHANNEL_LINK]: previewPage(
            undated + message(said("Late"), { number: 99, at: at(29) }),
            90,
        ),
        [`${CHANNEL_LINK}?before=90`]: previewPage(
            message(said("Early"), { number: 80, at: at(20) }),
        ),
    })
    const channels = new TelegramChannels(sources, () => after(30).getTime())
    const feed = await channels.latest(CHANNEL_LINK)
    assert.equal(feed.items.length, 2)
})

test("a poll reads back 12 hours, so it sees messages edited hours later", async () => {
    const sources = channelAt(after(24))
    const channels = new TelegramChannels(sources, () => after(24).getTime())
    const feed = await channels.latest(CHANNEL_LINK)
    assert.ok(Date.parse(feed.items.at(-1)!.pubDate) <= after(12).getTime())
})
