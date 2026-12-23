import type {
    FeedFetchOptions,
    FetchedFeed,
} from "../../application/feeds/feedFetcher.js"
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
import { readPageHtml } from "../platforms/readAnswer.js"
import type { Element } from "./telegramHtml.js"
import { telegramPage, type TelegramPreview } from "./telegramPage.js"
import { messageNumber, messageTime, telegramPost } from "./telegramPost.js"

const MESSAGE_NUMBER = /^[1-9]\d{0,9}$/

/**
 * A page holds only 20 messages, so a poll reads several, but stays small: it
 * may keep a reader waiting. What it does not get to, later polls read.
 */
const MAX_POLL_PAGES = 5
/** Messages this recent are read again, because channels edit them. */
const REREAD_MS = 12 * 60 * 60 * 1000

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

    async latest(
        rssLink: string,
        options?: FeedFetchOptions,
    ): Promise<FetchedFeed> {
        const channel = telegramChannelFromLink(rssLink)
        if (!channel) throw new InvalidProfileLink()
        const poll = new TelegramPoll((before) =>
            this.#preview(rssLink, before),
        )
        const first = await poll.first()
        const recent = this.now() - REREAD_MS
        const since = options?.since?.getTime()
        const gap = parseGap(options?.unfinished)
        let left = await poll.readBack(first.before, since ?? recent)
        if (left && gap) left = { ...left, until: gap.until }
        else if (gap) left = await poll.readBack(gap.before, gap.until)
        // Only an addition, so what it does not get to is no gap.
        else if (since) await poll.readBack(poll.reached, recent)
        return {
            ...(first.title ? { title: first.title } : {}),
            kind: "posts",
            ...(first.imageUrl ? { imageUrl: first.imageUrl } : {}),
            fetchedAt: new Date(this.now()),
            items: poll.messages.flatMap((message) =>
                telegramPost(channel, message),
            ),
            ...(left ? { unfinished: `${left.before}:${left.until}` } : {}),
            ...(poll.retryAt ? { retryAt: poll.retryAt } : {}),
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

/** Messages not read yet: those before `before`, back to the time `until`. */
type Gap = { before: string; until: number }

function parseGap(unfinished: string | undefined): Gap | undefined {
    const [, before, until] = unfinished?.match(/^([1-9]\d{0,9}):(\d+)$/) ?? []
    return before ? { before, until: Number(until) } : undefined
}

/** The pages one poll reads. The first has to work; the rest are additions. */
class TelegramPoll {
    readonly messages: Element[] = []
    /** Set when Telegram refused a page and named a time to come back. */
    retryAt?: number
    /** Where the page after the last one read starts. */
    reached?: string
    #pages = 0
    #oldest = Infinity
    #refused = false

    constructor(
        private readonly read: (before?: string) => Promise<TelegramPreview>,
    ) {}

    async first(): Promise<TelegramPreview> {
        const page = await this.read()
        this.#add(page, undefined)
        return page
    }

    /**
     * Reads on from `before` to messages older than `until`. Gives what is
     * left when a page fails or the poll has read enough.
     */
    async readBack(
        before: string | undefined,
        until: number,
    ): Promise<Gap | undefined> {
        if (before !== this.reached) this.#oldest = Infinity
        this.reached = before
        while (this.reached && this.#oldest >= until) {
            const left = { before: this.reached, until }
            if (this.#refused || this.#pages >= MAX_POLL_PAGES) return left
            try {
                this.#add(await this.read(this.reached), this.reached)
            } catch (error) {
                if (!(error instanceof SourceUnavailable)) throw error
                this.#refused = true
                this.retryAt = error.retryAt
                return left
            }
        }
        return undefined
    }

    #add(page: TelegramPreview, before: string | undefined) {
        this.#pages++
        this.messages.push(...newestFirst(page))
        this.reached = olderThan(page, before)
        this.#oldest = Math.min(
            ...page.messages.flatMap((message) => messageTime(message) ?? []),
        )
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
