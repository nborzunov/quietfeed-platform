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
    blueskyDidFromLink,
    blueskyProfileLink,
    isBlueskyHost,
} from "../../domain/sources/sourceLink.js"
import { readJson } from "../platforms/readAnswer.js"
import {
    blueskyPost,
    hiddenByModerators,
    hiddenFromSignedOut,
    shownAvatar,
    withdrawnPost,
    type BlueskyAuthor,
    type BlueskyFeedItem,
} from "./blueskyPost.js"

export const BLUESKY_API_BASE = "https://public.api.bsky.app/xrpc"
/** The most posts the author feed returns per page. */
const PAGE_SIZE = 100
const HANDLE = /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i
const ACCOUNT_ID = /^did:[a-z]+:[\w.:%-]+$/

/** How long a rate limit is waited out when Bluesky names no time. */
const RATE_LIMIT_WAIT_MS = 60 * 60 * 1000

type AuthorFeed = { feed: BlueskyFeedItem[]; cursor?: string }
type Replies = { feed: BlueskyFeedItem[]; retryAt?: number }

/**
 * Bluesky accounts through the public API, which needs no sign-in. A Source
 * is stored under the account's permanent id (its DID), so a renamed handle
 * keeps it. Polling and older Posts read the same author feed.
 */
export class BlueskyAccounts implements SourcePlatform, OlderPostsReader {
    readonly olderPosts = this

    constructor(private readonly fetchSource: typeof fetch) {}

    handles(link: URL): boolean {
        return isBlueskyHost(link.hostname)
    }

    owns(rssLink: string): boolean {
        try {
            return blueskyDidFromLink(rssLink) !== undefined
        } catch {
            return false
        }
    }

    async resolve(link: URL): Promise<string> {
        const [first, actor = "", tab, ...more] = link.pathname
            .split("/")
            .filter(Boolean)
        const name = decodeActor(actor)
        if (
            first !== "profile" ||
            !name ||
            (tab !== undefined && tab !== "rss") ||
            more.length > 0
        )
            throw new InvalidProfileLink()
        const profile = await this.#profile(name)
        if (!profile?.did || hiddenByModerators(profile))
            throw new UnreadableProfile()
        if (hiddenFromSignedOut(profile)) throw new PrivateProfile()
        return blueskyProfileLink(profile.did)
    }

    async latest(rssLink: string): Promise<FetchedFeed> {
        const did = blueskyDidFromLink(rssLink)
        if (!did) throw new InvalidProfileLink()
        const replies = this.#newestReplies(did)
        try {
            return await this.#newest(did, replies)
        } catch (error) {
            const { retryAt } = await replies
            if (!retryAt || !(error instanceof SourceUnavailable)) throw error
            throw new SourceUnavailable(
                error.message,
                Math.max(retryAt, error.retryAt ?? 0),
                error.removed,
                error.status,
            )
        }
    }

    /**
     * The newest posts with every reply, because the main list leaves out a
     * thread's reply when the thread starts on a later page. Only an addition:
     * a poll keeps its Posts without it, and the next one comes no sooner than
     * `retryAt`.
     */
    async #newestReplies(did: string): Promise<Replies> {
        try {
            const page = await this.#feed(did, "posts_with_replies")
            return { feed: page?.feed ?? [] }
        } catch (error) {
            if (!(error instanceof SourceUnavailable)) throw error
            return { feed: [], retryAt: error.retryAt }
        }
    }

    async #newest(did: string, asked: Promise<Replies>): Promise<FetchedFeed> {
        // The main list: newest posts and own threads, even of an account that
        // mostly replies to others.
        const [profile, page, replies] = await Promise.all([
            this.#profile(did),
            this.#feed(did, "posts_and_author_threads"),
            asked,
        ])
        if (!profile || !page)
            throw new SourceUnavailable(
                "Source was not found",
                undefined,
                true,
                400,
            )
        if (hiddenFromSignedOut(profile)) throw new PrivateProfile()
        if (hiddenByModerators(profile)) throwHidden()
        // A post is in both lists; a repost of it is an entry of its own.
        const feed = [
            ...new Map(
                [...page.feed, ...replies.feed]
                    .filter((item) => item?.post && !item.reason)
                    .map((item) => [item.post.uri, item]),
            ).values(),
        ]
        const title = profile.displayName?.trim() || profile.handle
        const imageUrl = shownAvatar(profile)
        return {
            ...(title ? { title } : {}),
            kind: "posts",
            ...(imageUrl ? { imageUrl } : {}),
            fetchedAt: new Date(),
            items: feed.flatMap((item) => blueskyPost(did, item)),
            withdrawn: feed.flatMap((item) => withdrawnPost(did, item)),
            ...(replies.retryAt ? { retryAt: replies.retryAt } : {}),
        }
    }

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        // Bluesky answers a cursor it cannot read with a server error.
        if (cursor !== undefined && Number.isNaN(Date.parse(cursor)))
            throw new InvalidOlderPostsCursor()
        const did = blueskyDidFromLink(rssLink)
        if (!did) return { items: [] }
        const page = await this.#feed(
            did,
            "posts_with_replies",
            cursor,
            options.signal,
        )
        // It may only be deactivated for a while: the load fails and is retried
        // until the Source is unreachable (#99).
        if (!page) throw new SourceUnavailable("Source was not found")
        const author = page.feed.find(({ post }) => post?.author?.did === did)
            ?.post.author
        if (hiddenFromSignedOut(author)) throw new PrivateProfile()
        if (hiddenByModerators(author)) throwHidden()
        const next = page.cursor
        return {
            items: page.feed.flatMap((item) => blueskyPost(did, item)),
            // A cursor that repeats itself would never end.
            ...(next && next !== cursor ? { next } : {}),
        }
    }

    /** Undefined when Bluesky has no such account, or it is taken down. */
    async #profile(actor: string): Promise<BlueskyAuthor | undefined> {
        return this.#get<BlueskyAuthor>("app.bsky.actor.getProfile", { actor })
    }

    async #feed(
        actor: string,
        filter: "posts_and_author_threads" | "posts_with_replies",
        cursor?: string,
        signal?: AbortSignal,
    ): Promise<AuthorFeed | undefined> {
        const page = await this.#get<AuthorFeed>(
            "app.bsky.feed.getAuthorFeed",
            {
                actor,
                limit: String(PAGE_SIZE),
                filter,
                ...(cursor ? { cursor } : {}),
            },
            signal,
        )
        if (page && !Array.isArray(page.feed))
            throw new SourceUnavailable("Provider sent an unreadable answer")
        return page
    }

    /** One API call; undefined when the account is gone (a 400 here). */
    async #get<T>(
        method: string,
        query: Record<string, string>,
        signal?: AbortSignal,
    ): Promise<T | undefined> {
        const url = new URL(`${BLUESKY_API_BASE}/${method}`)
        for (const [name, value] of Object.entries(query))
            url.searchParams.set(name, value)
        try {
            return await readJson<T>(this.fetchSource, url, signal)
        } catch (error) {
            if (!(error instanceof SourceUnavailable)) throw error
            if (error.status === 400) return undefined
            if (error.status !== 429 || error.retryAt) throw error
            throw new SourceUnavailable(
                error.message,
                Date.now() + RATE_LIMIT_WAIT_MS,
                false,
                429,
            )
        }
    }
}

function throwHidden(): never {
    throw new SourceUnavailable("Bluesky hides this account")
}

function decodeActor(part: string): string | undefined {
    try {
        const actor = decodeURIComponent(part)
        return HANDLE.test(actor) || ACCOUNT_ID.test(actor) ? actor : undefined
    } catch {
        return undefined
    }
}
