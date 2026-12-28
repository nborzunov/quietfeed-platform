import assert from "node:assert/strict"
import { test } from "node:test"
import { InvalidOlderPostsCursor } from "../../application/feeds/olderPostsReader.js"
import { refreshSource } from "../../application/sources/refreshSource.js"
import {
    faultOf,
    SourceUnavailable,
} from "../../domain/sources/refreshPolicy.js"
import {
    InvalidProfileLink,
    PrivateProfile,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import {
    carriesShortPosts,
    exportedFeedLink,
} from "../../domain/sources/sourceLink.js"
import { featuresOff } from "../../test/support/featuresOff.js"
import { loadRecorded } from "../../test/support/olderPostsLoad.js"
import {
    CHANNEL_LINK,
    message,
    type Page,
    previewPage,
    recordedPage,
    said,
    telegramSources,
} from "../../test/support/telegramReplay.js"
import { messages as m } from "../i18n/en.js"
import { RssFeedFetcher } from "../rss/rssFeedFetcher.js"
import { TelegramChannels } from "./telegramChannels.js"

const NOW = Date.parse("2026-12-01T12:00:00Z")

function sourceReader(extra?: Record<string, Page>) {
    const sources = telegramSources(extra)
    return { sources, reader: new RssFeedFetcher(sources) }
}

function channels(extra?: Record<string, Page>) {
    const sources = telegramSources(extra)
    return { sources, channels: new TelegramChannels(sources, () => NOW) }
}

/** The Posts read from one page holding these messages. */
async function read(...messages: string[]) {
    const { reader } = sourceReader({
        [CHANNEL_LINK]: previewPage(messages.join("")),
    })
    return (await reader.fetch(CHANNEL_LINK)).items
}

test("every link to a channel becomes its one Source link", async () => {
    const { reader } = sourceReader()
    for (const link of [
        "https://t.me/telegram",
        "https://t.me/Telegram/",
        "https://t.me/s/telegram?before=100",
        "https://telegram.me/telegram",
        "https://www.t.me/telegram",
        "https://telegram.t.me/",
    ])
        assert.equal(await reader.resolve(link), CHANNEL_LINK, link)
    assert.equal(carriesShortPosts(CHANNEL_LINK), true)
    assert.equal(exportedFeedLink(CHANNEL_LINK), CHANNEL_LINK)
})

test("another name of a channel leads to the Source under its own name", async () => {
    const { reader } = sourceReader({
        "https://t.me/s/tgnews": recordedPage("channel-1"),
    })
    assert.equal(await reader.resolve("https://t.me/tgnews"), CHANNEL_LINK)
})

test("a channel without a preview, and private links, say so", async () => {
    const { reader, sources } = sourceReader({
        "https://t.me/closed": recordedPage("profile-channel"),
    })
    await assert.rejects(reader.resolve("https://t.me/closed"), PrivateProfile)
    const asked = sources.calls.length
    for (const link of [
        "https://t.me/+AbCdEfGh",
        "https://t.me/joinchat/AbCdEfGh",
        "https://t.me/c/1234567/89",
    ])
        await assert.rejects(reader.resolve(link), PrivateProfile, link)
    assert.equal(sources.calls.length, asked)
})

test("a link that leads to no channel gives a clear reason", async () => {
    const { reader } = sourceReader()
    await assert.rejects(
        reader.resolve("https://t.me/nobody_here"),
        UnreadableProfile,
    )
    for (const link of [
        "https://t.me/botfather",
        "https://t.me/telegram/455",
        "https://t.me/addstickers/Animals",
        "https://t.me/",
    ])
        await assert.rejects(reader.resolve(link), InvalidProfileLink, link)
})

test("a poll gives the channel's name, picture and messages as short Posts", async () => {
    const feed = await sourceReader().reader.fetch(CHANNEL_LINK)
    assert.equal(feed.title, "Telegram News")
    assert.equal(feed.kind, "posts")
    assert.match(feed.imageUrl ?? "", /^https:\/\/cdn1\.telesco\.pe\/file\//)
    assert.deepEqual(
        feed.items.map((item) => item.id),
        [460, 458, 457, 455].map((number) => `telegram:telegram/${number}`),
    )
    const video = feed.items.at(-1)!
    assert.equal(video.link, "https://t.me/telegram/455")
    assert.equal(video.pubDate, "2026-08-26T19:11:05.000Z")
    assert.match(video.title, /^Welcome Messages\. Group and channel owners/)
    assert.match(video.contentSnippet, /^…/)
    assert.match(
        video.content,
        /<a href="https:\/\/t\.me\/telegram\/455"><img /,
    )
    assert.match(video.content, /<b>Welcome Messages\.<\/b>/)
    assert.ok(feed.items.every((item) => item.imageUrl))
})

test("the first Subscription loads the channel to its first message, each Post once", async () => {
    const { store, run } = await loadRecorded(CHANNEL_LINK, telegramSources())
    assert.equal(await run(), 3)
    const stored = async () =>
        (await store.posts.listByLink(CHANNEL_LINK)).map((post) => post.id)
    const ids = [460, 458, 457, 455, 440, 423, 420, 4, 3].map(
        (number) => `telegram:telegram/${number}`,
    )
    assert.deepEqual((await stored()).sort(), ids.sort())
    assert.equal(
        (await store.sourceHistories.find(CHANNEL_LINK))?.state,
        "complete",
    )
    await refreshSource(CHANNEL_LINK, {
        ...featuresOff,
        ...store,
        feeds: sourceReader().reader,
    })
    assert.equal((await stored()).length, ids.length)
})

test("pages follow each other to the first message", async () => {
    const { channels: reader } = channels()
    const first = await reader.readPage(CHANNEL_LINK, undefined)
    const middle = await reader.readPage(CHANNEL_LINK, first.next)
    const last = await reader.readPage(CHANNEL_LINK, middle.next)
    assert.deepEqual(
        [first.next, middle.next, last.next],
        ["441", "420", undefined],
    )
    // "Channel created" and the change of its name are not Posts.
    assert.deepEqual(
        last.items.map((item) => item.id),
        ["telegram:telegram/4", "telegram:telegram/3"],
    )
    assert.deepEqual(await reader.readPage(CHANNEL_LINK, "1"), { items: [] })
    await assert.rejects(
        reader.readPage(CHANNEL_LINK, "abc"),
        InvalidOlderPostsCursor,
    )
})

test("a page that leads nowhere further back is the last", async () => {
    const { channels: reader } = channels({
        [`${CHANNEL_LINK}?before=9`]: previewPage(message(said("One")), 9),
    })
    assert.equal((await reader.readPage(CHANNEL_LINK, "9")).next, undefined)
})

/** A busy channel: every page is full and a message comes every `minutes`. */
function busy(minutes: number, extra: Record<string, Page> = {}) {
    const page = (newest: number) =>
        previewPage(
            Array.from({ length: 20 }, (_, index) =>
                message(said(`Message ${newest - index}`), {
                    number: newest - index,
                    at: new Date(
                        NOW - (1000 - newest + index) * minutes * 60_000,
                    ).toISOString(),
                }),
            )
                .reverse()
                .join(""),
            newest - 19,
        )
    return channels({
        [CHANNEL_LINK]: page(1000),
        ...Object.fromEntries(
            [981, 961, 941, 921, 901].map((before) => [
                `${CHANNEL_LINK}?before=${before}`,
                page(before - 1),
            ]),
        ),
        ...extra,
    })
}

test("a poll of a busy channel reads back over the time between two polls", async () => {
    const half = busy(20)
    const feed = await half.channels.latest(CHANNEL_LINK)
    assert.equal(half.sources.calls.length, 2)
    assert.equal(feed.items.length, 40)
    assert.equal(new Set(feed.items.map((item) => item.id)).size, 40)

    const rushed = busy(1)
    assert.equal((await rushed.channels.latest(CHANNEL_LINK)).items.length, 100)
    assert.equal(rushed.sources.calls.length, 5)
})

test("a poll refused halfway keeps its Posts and waits as long as asked", async () => {
    const { channels: reader } = busy(20, {
        [`${CHANNEL_LINK}?before=981`]: {
            status: 429,
            headers: { "retry-after": "120" },
        },
    })
    const feed = await reader.latest(CHANNEL_LINK)
    assert.equal(feed.items.length, 20)
    assert.ok(feed.retryAt! > Date.now() + 100_000)
})

test("a rate limit is not the channel's fault, and a channel that is gone is", async () => {
    const failure = (extra: Record<string, Page>) =>
        sourceReader(extra)
            .reader.fetch("https://t.me/s/somewhere")
            .catch((error: unknown) => error)
    const limited = await failure({
        "https://t.me/s/somewhere": { status: 429 },
    })
    assert.equal(faultOf(limited), "ours")
    const gone = await failure({})
    assert.ok(gone instanceof SourceUnavailable && gone.removed)
    assert.equal(faultOf(gone), "source")
    assert.ok(
        (await failure({
            "https://t.me/somewhere": recordedPage("profile-channel"),
        })) instanceof PrivateProfile,
    )
})

test("an unknown page is a failure, never an empty channel or a finished history", async () => {
    const undated = `<div class="tgme_widget_message" data-post="telegram/5">New</div>`
    for (const page of ["<html>Busy</html>", previewPage(undated)]) {
        const { channels: reader } = channels({ [CHANNEL_LINK]: page })
        await assert.rejects(reader.latest(CHANNEL_LINK), SourceUnavailable)
        await assert.rejects(
            reader.readPage(CHANNEL_LINK, undefined),
            SourceUnavailable,
        )
    }
    assert.deepEqual(await read(), [])
})

test("a message forwarded from elsewhere is left out, the channel's own is kept", async () => {
    const from = (inner: string) =>
        `<div class="tgme_widget_message_forwarded_from">Forwarded from ${inner}</div>`
    const name = (href: string) =>
        `<a class="tgme_widget_message_forwarded_from_name" href="${href}">Name</a>`
    const items = await read(
        message(from(name("https://t.me/other/7")) + said("Theirs")),
        message(from("<span>Ada</span>") + said("A person's")),
        message(from(name("https://t.me/Telegram/7")) + said("Ours")),
    )
    assert.deepEqual(
        items.map((item) => item.title),
        ["Ours"],
    )
})

test("a reply shows what it answers, but is titled by its own words", async () => {
    const answered = `<a class="tgme_widget_message_reply" href="https://t.me/telegram/499">
        <div class="tgme_widget_message_author"><span class="tgme_widget_message_author_name">Telegram News</span></div>
        <div class="tgme_widget_message_text js-message_reply_text">The first part</div></a>`
    const [post] = await read(message(answered + said("The second part")))
    assert.equal(post?.title, "The second part")
    assert.match(
        post?.content ?? "",
        /telegram\/499"><strong>Telegram News<\/strong>.*<blockquote><p>The first part<\/p><\/blockquote><p>The second part<\/p>$/,
    )
})

test("text keeps its author's marks, links and blocks, and nothing else", async () => {
    const [post] = await read(
        message(
            said(
                `<b>Bold<br/><br/>on</b> <i class="emoji"><b>⚡</b></i> a &lt;tag&gt; <a href="?q=%23news" onclick="x()">#news</a>` +
                    `<a href="javascript:alert(1)">bad</a><br/><br/>Next<script>alert(1)</script>` +
                    `<blockquote expandable>Said <i>so</i></blockquote><pre>a<br/>  b</pre>`,
            ),
        ),
    )
    assert.equal(
        post?.content,
        `<p><b>Bold<br><br>on</b> ⚡ a &lt;tag&gt; <a href="https://t.me/s/telegram?q=%23news">#news</a>bad</p>` +
            `<p>Next</p><blockquote><p>Said <i>so</i></p></blockquote><pre>a\n  b</pre>`,
    )
    assert.equal(post?.title, "Bold")
})

test("words hidden until they are tapped stay out of the list", async () => {
    const [post] = await read(
        message(said("The killer is <tg-spoiler>the butler</tg-spoiler>")),
    )
    assert.equal(post?.title, "The killer is …")
    assert.match(post?.content ?? "", /the butler/)
})

test("an album shows every picture, and a wordless message is named by what it holds", async () => {
    const photo = (name: string) =>
        `<a class="tgme_widget_message_photo_wrap" href="https://t.me/telegram/500?single" style="width:453px;background-image:url('https://cdn1.telesco.pe/file/${name}.jpg')"></a>`
    const [album] = await read(message(photo("one") + photo("two")))
    assert.equal(album?.title, m.socialPost.photo)
    assert.equal(album?.content.match(/<img /g)?.length, 2)
    assert.equal(album?.imageUrl, "https://cdn1.telesco.pe/file/one.jpg")

    const poll = `<div class="tgme_widget_message_poll"><div class="tgme_widget_message_poll_question">Tea or coffee?</div>
        <div class="tgme_widget_message_poll_option_text">Tea</div><div class="tgme_widget_message_poll_option_text">Coffee</div></div>`
    const [asked] = await read(message(poll))
    assert.equal(asked?.title, "Tea or coffee?")
    assert.match(
        asked?.content ?? "",
        /<ul><li>Tea<\/li><li>Coffee<\/li><\/ul>/,
    )

    const file = `<a class="tgme_widget_message_document_wrap" href="https://t.me/telegram/500"><div class="tgme_widget_message_document_title">report.pdf</div></a>`
    assert.equal((await read(message(file)))[0]?.title, "report.pdf")

    const [other] = await read(message(""))
    assert.equal(other?.title, m.socialPost.postOnTelegram)
    assert.ok(other?.content.includes(m.socialPost.openOnTelegram))
})
