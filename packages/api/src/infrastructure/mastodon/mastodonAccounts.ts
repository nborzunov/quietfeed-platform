import type { FetchedFeed } from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
} from "../../application/feeds/olderPostsReader.js"
import type { SourcePlatform } from "../../application/feeds/sourcePlatform.js"
import { SourceUnavailable } from "../../domain/sources/refreshPolicy.js"
import {
    PrivateProfile,
    UnreadableProfile,
} from "../../domain/sources/source.js"
import {
    isSpotifyHost,
    isYoutubeHost,
    mastodonAccountFromLink,
    mastodonAccountLink,
} from "../../domain/sources/sourceLink.js"
import { webUrl } from "../platforms/postHtml.js"
import { FEED_ACCEPT } from "../rss/rssFeed.js"
import { readJson, UnreadableAnswer } from "../platforms/readJson.js"
import {
    mastodonPost,
    type MastodonAccount,
    type MastodonStatus,
} from "./mastodonPost.js"

/** The most statuses an instance returns per page. */
const PAGE_SIZE = 40
const PROFILE_PATH = /^\/(?:@|users\/)([\w.-]+(?:@[\w.-]+)?)$/
const STATUS_ID = /^\w+$/

/**
 * Mastodon accounts, and those of other fediverse servers with the same API,
 * through each instance's public API without signing in. Instances have no
 * list, so a profile-like link is confirmed by asking its server. A Source is
 * stored under the account's id on its own instance, so a poll needs no
 * lookup and no RSS link can be mistaken for one.
 */
export class MastodonAccounts implements SourcePlatform {
    constructor(private readonly fetchSource: typeof fetch) {}

    handles(link: URL): boolean {
        return (
            this.owns(link.toString()) ||
            (PROFILE_PATH.test(link.pathname) &&
                // `/@name.rss` is the account's feed: an RSS link.
                !/\.(?:rss|atom|json)$/i.test(link.pathname) &&
                !isYoutubeHost(link.hostname) &&
                !isSpotifyHost(link.hostname))
        )
    }

    owns(rssLink: string): boolean {
        try {
            return mastodonAccountFromLink(rssLink) !== undefined
        } catch {
            return false
        }
    }

    async resolve(link: URL): Promise<string | undefined> {
        const stored = mastodonAccountFromLink(link.toString())
        if (stored) return mastodonAccountLink(stored.origin, stored.id)
        const name = link.pathname.match(PROFILE_PATH)?.[1]
        if (!name) return undefined
        const account = await this.#lookup(link.origin, name, link)
        if (!account) return undefined
        // An account of another instance is complete only on its own.
        const home = new URL(webUrl(account.url) ?? link.origin).origin
        if (home === link.origin || !account.username) {
            if (account.suspended) throw new UnreadableProfile()
            return mastodonAccountLink(link.origin, account.id!)
        }
        // Another instance's suspension of the account says nothing here.
        const own = await this.#lookup(home, account.username)
        if (!own || own.suspended) throw new UnreadableProfile()
        return mastodonAccountLink(home, own.id!)
    }

    async latest(rssLink: string): Promise<FetchedFeed> {
        const stored = mastodonAccountFromLink(rssLink)
        if (!stored) throw new UnreadableProfile()
        try {
            const [account, statuses] = await Promise.all([
                this.#account(rssLink),
                this.#statuses(rssLink),
            ])
            const title = account.display_name?.trim() || account.username
            const imageUrl = webUrl(account.avatar_static)
            return {
                ...(title ? { title } : {}),
                kind: "posts",
                ...(imageUrl ? { imageUrl } : {}),
                fetchedAt: new Date(),
                items: statuses.flatMap((status) =>
                    mastodonPost(stored, status),
                ),
            }
        } catch (error) {
            if (refusedSignedOut(error)) throw new PrivateProfile()
            throw error
        }
    }

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        if (cursor !== undefined && !STATUS_ID.test(cursor))
            throw new InvalidOlderPostsCursor()
        const stored = mastodonAccountFromLink(rssLink)
        if (!stored) return { items: [] }
        const statuses = await this.#statuses(rssLink, cursor, options.signal)
        // A suspended account has no statuses either: that is no end.
        if (statuses.length === 0) await this.#account(rssLink, options.signal)
        const next = statuses.at(-1)?.id
        return {
            items: statuses.flatMap((status) => mastodonPost(stored, status)),
            // A page that ends where it was asked to start would never end.
            ...(next && next !== cursor ? { next } : {}),
        }
    }

    /** The Source's account; fails while its instance has it suspended. */
    async #account(
        rssLink: string,
        signal?: AbortSignal,
    ): Promise<MastodonAccount> {
        const account = await readJson<MastodonAccount>(
            this.fetchSource,
            new URL(rssLink),
            signal,
        )
        if (account?.suspended)
            throw new SourceUnavailable("The account is suspended")
        return account
    }

    async #statuses(
        rssLink: string,
        before?: string,
        signal?: AbortSignal,
    ): Promise<MastodonStatus[]> {
        const url = new URL(`${rssLink}/statuses`)
        url.searchParams.set("limit", String(PAGE_SIZE))
        url.searchParams.set("exclude_reblogs", "true")
        // Mastodon keeps the account's replies to itself: its threads.
        url.searchParams.set("exclude_replies", "true")
        if (before) url.searchParams.set("max_id", before)
        const statuses = await readJson<MastodonStatus[]>(
            this.fetchSource,
            url,
            signal,
        )
        if (!Array.isArray(statuses))
            throw new SourceUnavailable("Provider sent an unreadable answer")
        return statuses
    }

    /**
     * The account called `name` on the server at `origin`; undefined when
     * that server is not an instance. When it does not say, `link`, the
     * pasted address, decides: a feed there means a site that fails unknown
     * addresses.
     */
    async #lookup(
        origin: string,
        name: string,
        link?: URL,
    ): Promise<MastodonAccount | undefined> {
        const url = new URL("/api/v1/accounts/lookup", origin)
        url.searchParams.set("acct", name)
        try {
            const account = await readJson<MastodonAccount>(
                this.fetchSource,
                url,
            )
            if (typeof account?.id === "string" && STATUS_ID.test(account.id))
                return account
        } catch (error) {
            if (!(error instanceof SourceUnavailable)) throw error
            const instance = await this.#isInstance(origin).catch(
                async (undecided: unknown) => {
                    if (link && (await this.#isOtherFeed(link))) return false
                    throw undecided
                },
            )
            if (!instance) return undefined
            if (refusedSignedOut(error)) throw new PrivateProfile()
            if (error.removed) throw new UnreadableProfile()
            throw error
        }
        return undefined
    }

    /** A feed, but not the one Mastodon serves at a profile's address. */
    async #isOtherFeed(link: URL): Promise<boolean> {
        try {
            const response = await this.fetchSource(link, {
                headers: { accept: FEED_ACCEPT },
                signal: AbortSignal.timeout(15_000),
            })
            const start = (await response.text()).slice(0, 2_000)
            return (
                /<(?:rss|feed|rdf:RDF)[\s>]/i.test(start) &&
                !/<generator[^>]*>\s*Mastodon/i.test(start)
            )
        } catch {
            return false
        }
    }

    /** Throws when the server is down or busy, which says neither. */
    async #isInstance(origin: string): Promise<boolean> {
        try {
            const instance = await readJson<{ domain?: unknown }>(
                this.fetchSource,
                new URL("/api/v2/instance", origin),
            )
            return typeof instance?.domain === "string"
        } catch (error) {
            if (isTemporary(error)) throw error
            return false
        }
    }
}

function isTemporary(error: unknown): boolean {
    if (!(error instanceof SourceUnavailable)) return false
    if (error instanceof UnreadableAnswer) return false
    const { status } = error
    return (
        status === undefined ||
        status === 408 ||
        status === 429 ||
        status >= 500
    )
}

/** The instance answers only people who are signed in. */
function refusedSignedOut(error: unknown): boolean {
    return (
        error instanceof SourceUnavailable &&
        (error.status === 401 || error.status === 403)
    )
}
