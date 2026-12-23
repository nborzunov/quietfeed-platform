/** Findings of the reviews of #87, each as the failure it described. */
import assert from "node:assert/strict"
import { test } from "node:test"
import type { FeedFetchOptions } from "../../application/feeds/feedFetcher.js"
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
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { User } from "../../domain/users/user.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { TelegramChannels } from "./telegramChannels.js"

const HOUR = 60 * 60 * 1000

/**
 * A channel with a message every 20 minutes until `at`, 20 on a page, whose
 * older pages answer `older` instead when it is given.
 */
function channelAt(at: Date, older?: Page, limit = Infinity) {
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
    const sources = telegramSources(
        { [CHANNEL_LINK]: page(newest + 1) },
        (address) => {
            const before = new URL(address).searchParams.get("before")
            return before ? (older ?? page(Number(before))) : undefined
        },
    )
    const limited = telegramSources({ [CHANNEL_LINK]: { status: 429 } })
    const answer: typeof fetch = (input, init) =>
        sources.calls.length < limit
            ? sources(input, init)
            : limited(CHANNEL_LINK, init)
    return Object.assign(answer, { calls: sources.calls })
}

const followerSince = (subscribedAt: Date) =>
    new Subscription({ userId: "ada", rssLink: CHANNEL_LINK, subscribedAt })

/** Polls the channel at each time and gives the numbers of its stored Posts. */
async function pollAt(
    times: { at: Date; older?: Page; down?: boolean; limit?: number }[],
) {
    const first = times[0]!.at
    const store = memoryRepositories({
        sources: [new Source({ rssLink: CHANNEL_LINK, lastFetchAt: first })],
        subscriptions: [followerSince(first)],
    })
    let calls = 0
    for (const { at, older, down, limit } of times) {
        const sources = down
            ? telegramSources({ [CHANNEL_LINK]: { status: 503 } })
            : channelAt(at, older, limit)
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
        calls = Math.max(calls, sources.calls.length)
    }
    // One poll stays small, however much there is to make up for.
    assert.ok(calls <= 5, `${calls} pages in one poll`)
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

test("a long gap is closed over several small polls", async () => {
    const polls = Array.from({ length: 5 }, (_, n) => ({ at: after(96 + n) }))
    assertNoGap(await pollAt([{ at: START }, ...polls]))
})

test("a catch-up that is refused each time still moves on", async () => {
    const polls = Array.from({ length: 12 }, (_, n) => ({
        at: after(72 + n / 4),
        limit: 2,
    }))
    assertNoGap(await pollAt([{ at: START }, ...polls]))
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
            message(said("Early"), { number: 80, at: at(1) }),
        ),
    })
    const channels = new TelegramChannels(sources, () => after(30).getTime())
    const feed = await channels.latest(CHANNEL_LINK, { since: START })
    assert.equal(feed.items.length, 2)
})

test("a poll soon after another still sees messages edited hours later", async () => {
    const sources = channelAt(after(24))
    const channels = new TelegramChannels(sources, () => after(24).getTime())
    const feed = await channels.latest(CHANNEL_LINK, { since: after(23.75) })
    assert.ok(Date.parse(feed.items.at(-1)!.pubDate) <= after(12).getTime())
})

test("a channel nobody follows is read as if for the first time", async () => {
    const store = memoryRepositories({
        sources: [
            new Source({
                rssLink: CHANNEL_LINK,
                lastFetchAt: START,
                refreshState: { unfinished: "100:0" },
            }),
        ],
    })
    const now = after(24 * 21)
    const sources = channelAt(now)
    const channels = new TelegramChannels(sources, () => now.getTime())
    const feeds = {
        fetch: (link: string, options?: FeedFetchOptions) =>
            channels.latest(link, options),
    }
    await refreshSource(CHANNEL_LINK, { ...store, feeds }, "preview", now)
    assert.equal(sources.calls.length, 2)
    const source = await store.sources.findByLink(CHANNEL_LINK)
    assert.equal(source?.refresh.state.unfinished, undefined)
})

test("messages a catch-up finds are not new to someone who followed after them", async () => {
    const store = memoryRepositories({
        sources: [new Source({ rssLink: CHANNEL_LINK, lastFetchAt: START })],
        subscriptions: [followerSince(START)],
        users: ["ada", "bo"].map(
            (id) =>
                new User({ id, email: `${id}@example.test`, createdAt: START }),
        ),
    })
    const poll = async (at: Date) => {
        const channels = new TelegramChannels(channelAt(at), () => at.getTime())
        const feeds = {
            fetch: (link: string, options?: FeedFetchOptions) =>
                channels.latest(link, options),
        }
        await refreshSource(CHANNEL_LINK, { ...store, feeds }, "automatic", at)
    }
    await poll(after(48))
    const joinedAt = after(48.1)
    await store.subscriptions.create(
        new Subscription({
            userId: "bo",
            rssLink: CHANNEL_LINK,
            subscribedAt: joinedAt,
        }),
    )
    const before = new Set(
        (await store.posts.listByLink(CHANNEL_LINK)).map((post) => post.id),
    )
    await poll(after(49))
    const found = (await store.posts.listByLink(CHANNEL_LINK)).filter(
        (post) => !before.has(post.id),
    )
    const unread = async (userId: string) =>
        (
            await store.userPosts.listByPostIds(
                userId,
                found.map((post) => post.id),
            )
        ).filter((state) => state.readState === "unread").length
    const foundSince = (at: Date) =>
        found.filter((post) => post.publishedAt!.getTime() >= at.getTime())
            .length
    assert.ok(foundSince(START) > foundSince(joinedAt))
    assert.equal(await unread("ada"), foundSince(START))
    assert.equal(await unread("bo"), foundSince(joinedAt))
})

test("a refused first poll does not leave old messages to arrive as new", async () => {
    const store = memoryRepositories({
        users: [
            new User({
                id: "ada",
                email: "ada@example.test",
                createdAt: START,
            }),
        ],
    })
    const poll = async (
        at: Date,
        mode: "preview" | "automatic",
        limit?: number,
    ) => {
        const channels = new TelegramChannels(
            channelAt(at, undefined, limit),
            () => at.getTime(),
        )
        const feeds = {
            fetch: (link: string, options?: FeedFetchOptions) =>
                channels.latest(link, options),
        }
        await refreshSource(CHANNEL_LINK, { ...store, feeds }, mode, at)
    }
    await poll(START, "preview", 1)
    const joinedAt = after(0.1)
    await store.subscriptions.create(followerSince(joinedAt))
    await poll(after(1), "automatic")
    const posts = await store.posts.listByLink(CHANNEL_LINK)
    const unread = (
        await store.userPosts.listByPostIds(
            "ada",
            posts.map((post) => post.id),
        )
    ).filter((state) => state.readState === "unread")
    assert.ok(posts.length > 20)
    assert.equal(
        unread.length,
        posts.filter(
            (post) => post.publishedAt!.getTime() >= joinedAt.getTime(),
        ).length,
    )
})
