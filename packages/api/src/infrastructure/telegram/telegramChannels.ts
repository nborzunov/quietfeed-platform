import type { FetchedFeed } from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
    type OlderPostsReader,
} from "../../application/feeds/olderPostsReader.js"
import type { SourcePlatform } from "../../application/feeds/sourcePlatform.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    InvalidProfileLink,
    PrivateProfile,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import {
    isPrivateTelegramLink,
    isTelegramHost,
    telegramChannelFromLink,
    telegramChannelLink,
    telegramNameFromLink,
} from "../../domain/sources/sourceLink.js"
import { readPageHtml, UnreadableAnswer } from "../platforms/readAnswer.js"
import { telegramPage, type TelegramPreview } from "./telegramPage.js"
import { messageNumber, messageTime, telegramPost } from "./telegramPost.js"

const MESSAGE_NUMBER = /^[1-9]\d{0,9}$/

/**
 * A page holds only 20 messages, so a poll reads back over the longest time
 * between two polls, but no further than this many pages.
 */
const POLL_BACK_MS = 12 * 60 * 60 * 1000
const MAX_POLL_PAGES = 5

/**
 * Public Telegram channels through their web preview, which needs no
 * sign-in. A Source is stored under the channel's public name: the preview
 * can be asked for by nothing else, so a renamed channel is followed again.
 */
export class TelegramChannels implements SourcePlatform, OlderPostsReader {
    readonly olderPosts = this

    constructor(
        private readonly fetchSource: typeof fetch,
        private readonly now: () => number = Date.now,
    ) {}

    handles(link: URL): boolean {
        return isTelegramHost(link.hostname)
    }

    owns(rssLink: string): boolean {
        return telegramChannelFromLink(rssLink) !== undefined
    }

    async resolve(link: URL): Promise<string> {
        if (isPrivateTelegramLink(link)) throw new PrivateProfile()
        const name = telegramNameFromLink(link)
        if (!name) throw new InvalidProfileLink()
        const page = telegramPage(await this.#read(telegramChannelLink(name)))
        if (page.kind === "missing") throw new UnreadableProfile()
        if (page.kind === "other") throw new InvalidProfileLink()
        if (page.kind === "channel") throw new PrivateProfile()
        return telegramChannelLink(page.name || name)
    }

    async latest(rssLink: string): Promise<FetchedFeed> {
        const channel = telegramChannelFromLink(rssLink)
        if (!channel) throw new InvalidProfileLink()
        const first = await this.#preview(rssLink)
        const { messages, retryAt } = await this.#recent(rssLink, first)
        return {
            ...(first.title ? { title: first.title } : {}),
            kind: "posts",
            ...(first.imageUrl ? { imageUrl: first.imageUrl } : {}),
            fetchedAt: new Date(this.now()),
            items: messages.flatMap((message) =>
                telegramPost(channel, message),
            ),
            ...(retryAt ? { retryAt } : {}),
        }
    }

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        if (cursor !== undefined && !MESSAGE_NUMBER.test(cursor))
            throw new InvalidOlderPostsCursor()
        const channel = telegramChannelFromLink(rssLink)
        if (!channel) return { items: [] }
        const page = await this.#preview(rssLink, cursor, options.signal)
        const next = olderThan(page, cursor)
        return {
            items: newestFirst(page).flatMap((message) =>
                telegramPost(channel, message),
            ),
            ...(next ? { next } : {}),
        }
    }

    /**
     * The messages a poll may not have seen, newest first. Older pages are
     * an addition: when one fails, the poll keeps the Posts it has, and the
     * next one comes no sooner than `retryAt`.
     */
    async #recent(rssLink: string, first: TelegramPreview) {
        const messages = newestFirst(first)
        const since = this.now() - POLL_BACK_MS
        let page = first
        let before = olderThan(first, undefined)
        for (let pages = 1; pages < MAX_POLL_PAGES && before; pages++) {
            const oldest = messageTime(newestFirst(page).at(-1)!)
            if (oldest === undefined || oldest < since) break
            try {
                page = await this.#preview(rssLink, before)
            } catch (error) {
                if (!(error instanceof SourceUnavailable)) throw error
                return { messages, retryAt: error.retryAt }
            }
            messages.push(...newestFirst(page))
            before = olderThan(page, before)
        }
        return { messages }
    }

    /** A page of a followed channel's preview, or why it has none now. */
    async #preview(
        rssLink: string,
        before?: string,
        signal?: AbortSignal,
    ): Promise<TelegramPreview> {
        const page = telegramPage(await this.#read(rssLink, before, signal))
        if (page.kind === "channel") throw new PrivateProfile()
        if (page.kind !== "preview")
            throw new SourceUnavailable(
                "The channel is gone",
                undefined,
                true,
                404,
            )
        // A changed page must not look like a channel without messages.
        if (
            page.messages.length > 0 &&
            !page.messages.some((message) => messageTime(message))
        )
            throw new UnreadableAnswer()
        return page
    }

    #read(
        rssLink: string,
        before?: string,
        signal?: AbortSignal,
    ): Promise<string> {
        const url = new URL(rssLink)
        if (before) url.searchParams.set("before", before)
        return readPageHtml(this.fetchSource, url, signal)
    }
}

function newestFirst({ messages }: TelegramPreview) {
    return messages.toSorted(
        (a, b) => (messageNumber(b) ?? 0) - (messageNumber(a) ?? 0),
    )
}

/** Where the next older page starts; a page that goes nowhere is the last. */
function olderThan(
    { before }: TelegramPreview,
    cursor: string | undefined,
): string | undefined {
    if (!before || !MESSAGE_NUMBER.test(before)) return undefined
    return cursor && Number(before) >= Number(cursor) ? undefined : before
}
