import type { FetchedFeed } from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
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
import { readJson } from "../platforms/readJson.js"
import { webUrl } from "../platforms/postHtml.js"
import {
    blueskyPost,
    hiddenFromSignedOut,
    type BlueskyAuthor,
    type BlueskyFeedItem,
} from "./blueskyPost.js"

export const BLUESKY_API_BASE = "https://public.api.bsky.app/xrpc"
/** The most posts the author feed returns per page. */
const PAGE_SIZE = 100
const HANDLE = /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i
const ACCOUNT_ID = /^did:[a-z]+:[\w.:%-]+$/

type AuthorFeed = { feed: BlueskyFeedItem[]; cursor?: string }

/**
 * Bluesky accounts through the public API, which needs no sign-in. A Source
 * is stored under the account's permanent id (its DID), so a renamed handle
 * keeps it. Polling and older Posts read the same author feed.
 */
export class BlueskyAccounts implements SourcePlatform {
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
        if (!profile?.did) throw new UnreadableProfile()
        if (hiddenFromSignedOut(profile)) throw new PrivateProfile()
        return blueskyProfileLink(profile.did)
    }

    async latest(rssLink: string): Promise<FetchedFeed> {
        const did = blueskyDidFromLink(rssLink)
        if (!did) throw new InvalidProfileLink()
        const [profile, page] = await Promise.all([
            this.#profile(did),
            this.#feed(did),
        ])
        if (!profile || !page)
            throw new SourceUnavailable(
                "Source was not found",
                undefined,
                true,
                400,
            )
        if (hiddenFromSignedOut(profile)) throw new PrivateProfile()
        const title = profile.displayName?.trim() || profile.handle
        const imageUrl = webUrl(profile.avatar)
        return {
            ...(title ? { title } : {}),
            kind: "posts",
            ...(imageUrl ? { imageUrl } : {}),
            fetchedAt: new Date(),
            items: page.feed.flatMap((item) => blueskyPost(did, item)),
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
        const page = await this.#feed(did, cursor, options.signal)
        // Gone before the load began: nothing older. Gone halfway may only be
        // deactivated for a while, so the load fails and is retried daily.
        if (!page) {
            if (cursor === undefined) return { items: [] }
            throw new SourceUnavailable("Source was not found")
        }
        if (
            page.feed.some(
                ({ post }) =>
                    post?.author?.did === did &&
                    hiddenFromSignedOut(post.author),
            )
        )
            throw new PrivateProfile()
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
        cursor?: string,
        signal?: AbortSignal,
    ): Promise<AuthorFeed | undefined> {
        const page = await this.#get<AuthorFeed>(
            "app.bsky.feed.getAuthorFeed",
            {
                actor,
                limit: String(PAGE_SIZE),
                filter: "posts_and_author_threads",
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
            if (error instanceof SourceUnavailable && error.status === 400)
                return undefined
            throw error
        }
    }
}

function decodeActor(part: string): string | undefined {
    try {
        const actor = decodeURIComponent(part)
        return HANDLE.test(actor) || ACCOUNT_ID.test(actor) ? actor : undefined
    } catch {
        return undefined
    }
}
