import type { Validator } from "../../domain/sources/refreshPolicy.js"
import type { SourceKind } from "../../domain/sources/source.js"

export type { Validator }

export interface FetchedFeed {
    title?: string
    kind?: SourceKind
    imageUrl?: string
    fetchedAt: Date
    items: FetchedFeedItem[]
    /**
     * What stands in for Posts the platform has hidden from everyone: it
     * replaces those already stored, and the others never arrive.
     */
    withdrawn?: FetchedFeedItem[]
    /** The platform answered, but asks not to be polled again before this time. */
    retryAt?: number
    /** What `fetchIfChanged` asks with next time; empty when the site offers none. */
    validators?: Validator[]
}

export interface FetchedFeedItem {
    id: string
    title: string
    link: string
    pubDate: string
    content: string
    contentSnippet: string
    summary: string
    imageUrl?: string
    /** The platform withholds the picture, so one stored before goes too. */
    imageWithheld?: true
    /** An attached audio file, asked for over https. */
    audioUrl?: string
    /** How long it takes, when the platform or the feed says so. */
    lengthSeconds?: number
}

export interface FeedFetchOptions {
    existingSourceImageUrl?: string
    /**
     * Give the whole history where the platform answers with it at once: every
     * older Post is stored, so one that is not was added later, whatever its
     * date. Without it, the newest Posts only: older ones would pass for new.
     */
    wholeHistory?: boolean
    /**
     * Something new was announced, so an answer the platform kept from
     * earlier won't do. Not for every check: the platform has to make it anew.
     */
    pastCache?: boolean
}

export interface FeedFetcher {
    fetch(rssLink: string, options?: FeedFetchOptions): Promise<FetchedFeed>
    /** `fetch`, or undefined when the site says nothing changed since `known`. */
    fetchIfChanged?(
        rssLink: string,
        known: readonly Validator[],
        options?: FeedFetchOptions,
    ): Promise<FetchedFeed | undefined>
}
