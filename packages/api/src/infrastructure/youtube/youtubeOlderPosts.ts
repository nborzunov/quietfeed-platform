import type { FetchedFeedItem } from "../../application/feeds/feedFetcher.js"
import {
    InvalidOlderPostsCursor,
    type OlderPostsPage,
    type OlderPostsReader,
} from "../../application/feeds/olderPostsReader.js"
import {
    apiFault,
    type FailureFault,
} from "../../domain/sources/refreshPolicy.js"
import { playlistPostId } from "../../domain/posts/feedPostId.js"
import {
    channelIdFromLink,
    playlistIdFromLink,
} from "../../domain/sources/sourceLink.js"
import { feedText } from "../rss/feedText.js"

export const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3"
/** The most playlist items the Data API returns per page. */
const PAGE_SIZE = 50
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

/** Refusals about the channel's playlist, whatever key asks. */
const SOURCE_REASONS = new Set([
    "playlistItemsNotAccessible",
    "playlistOperationUnsupported",
    "watchHistoryNotAccessible",
    "watchLaterNotAccessible",
    "channelClosed",
    "channelSuspended",
])

/**
 * The Data API refused or failed (quota, rate limit, bad key, 5xx, network).
 * The page job retries it with backoff. The message never holds the key.
 */
export class YouTubeApiError extends Error {
    constructor(
        readonly status: number,
        readonly reason: string,
    ) {
        super(`YouTube Data API ${status} ${reason}`)
        this.name = "YouTubeApiError"
    }

    get fault(): FailureFault {
        return SOURCE_REASONS.has(this.reason)
            ? "source"
            : apiFault(this.status)
    }
}

/**
 * `empty` counts the pages in a row, up to this one's, that listed nothing
 * (a run of removed uploads); absent when the last page listed videos.
 */
type Cursor = { playlistId: string; pageToken?: string; empty?: number }

/** Empty pages in a row after which a playlist is taken to have ended. */
const MAX_EMPTY_PAGES = 3

type ApiFailure = { error?: { code?: number; errors?: { reason?: string }[] } }

type ChannelList = {
    items?: {
        contentDetails?: { relatedPlaylists?: { uploads?: string } }
    }[]
}

type PlaylistItem = {
    snippet?: { title?: string; description?: string }
    contentDetails?: { videoId?: string; videoPublishedAt?: string }
}

type PlaylistItemList = { nextPageToken?: string; items?: PlaylistItem[] }

/**
 * A YouTube channel's older videos from its uploads playlist, newest first, or
 * a playlist's videos in its own order, through the Data API: 50 per page, with
 * exact publish dates. Items match what
 * polling the free channel feed stores: the video id as the Post id, the watch
 * link and the same thumbnail. Each page costs one quota unit (the first page
 * one more, to find the playlist). A channel or playlist that no longer exists
 * reads as a last, empty page, so its load completes.
 */
export class YouTubeOlderPosts implements OlderPostsReader {
    constructor(
        private readonly apiKey: string,
        private readonly fetchApi: typeof fetch = fetch,
    ) {}

    async readPage(
        rssLink: string,
        cursor: string | undefined,
        options: { signal?: AbortSignal } = {},
    ): Promise<OlderPostsPage> {
        let position: Cursor | undefined
        const playlist = playlistIdFromLink(rssLink)
        if (cursor === undefined)
            position = playlist
                ? { playlistId: playlist }
                : await this.#uploads(rssLink, options.signal)
        else position = parseCursor(cursor)
        if (!position) return { items: [] }
        const list = await this.#get<PlaylistItemList>(
            "playlistItems",
            {
                part: "snippet,contentDetails",
                playlistId: position.playlistId,
                maxResults: String(PAGE_SIZE),
                ...(position.pageToken
                    ? { pageToken: position.pageToken }
                    : {}),
            },
            options.signal,
        )
        if (!list) return { items: [] }
        const listed = list.items ?? []
        const items = listed
            .flatMap(toItem)
            .map((item) =>
                playlist
                    ? { ...item, id: playlistPostId(playlist, item.id) }
                    : item,
            )
        // With no cap, a token that repeats the one asked for, or a long run
        // of pages that list nothing, must end the load rather than loop on
        // it; a few empty pages (removed uploads) carry on.
        const empty = listed.length > 0 ? 0 : (position.empty ?? 0) + 1
        const next =
            list.nextPageToken !== position.pageToken && empty < MAX_EMPTY_PAGES
                ? list.nextPageToken
                : undefined
        return {
            items,
            ...(next
                ? {
                      next: JSON.stringify({
                          playlistId: position.playlistId,
                          pageToken: next,
                          ...(empty > 0 ? { empty } : {}),
                      } satisfies Cursor),
                  }
                : {}),
        }
    }

    async #uploads(
        rssLink: string,
        signal?: AbortSignal,
    ): Promise<Cursor | undefined> {
        const channelId = channelIdFromLink(rssLink)
        if (!channelId) return undefined
        const channels = await this.#get<ChannelList>(
            "channels",
            { part: "contentDetails", id: channelId },
            signal,
        )
        const playlistId =
            channels?.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
        return playlistId ? { playlistId } : undefined
    }

    /** One API call; undefined when the resource is gone (404). */
    async #get<T>(
        resource: string,
        query: Record<string, string>,
        signal?: AbortSignal,
    ): Promise<T | undefined> {
        const url = new URL(`${YOUTUBE_API_BASE}/${resource}`)
        for (const [name, value] of Object.entries(query))
            url.searchParams.set(name, value)
        url.searchParams.set("key", this.apiKey)
        let response: Response
        try {
            response = await this.fetchApi(url, {
                headers: { accept: "application/json" },
                signal: signal
                    ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
                    : AbortSignal.timeout(15_000),
            })
        } catch (error) {
            // Shutting down: not a provider failure, so it uses no attempt's verdict.
            if (signal?.aborted)
                throw signal.reason ?? new DOMException("Aborted", "AbortError")
            // The URL holds the key; never pass the fetch error on.
            throw new YouTubeApiError(0, "network")
        }
        if (response.ok) return (await response.json()) as T
        const failure = (await response.json().catch(() => ({}))) as ApiFailure
        if (response.status === 404) return undefined
        const reason = failure.error?.errors?.[0]?.reason ?? "error"
        // The playlist changed or the token expired: it never works again.
        if (reason === "invalidPageToken") throw new InvalidOlderPostsCursor()
        throw new YouTubeApiError(response.status, reason)
    }
}

function parseCursor(cursor: string): Cursor {
    let parsed: Partial<Cursor>
    try {
        parsed = JSON.parse(cursor) as Partial<Cursor>
    } catch {
        throw new InvalidOlderPostsCursor()
    }
    if (typeof parsed?.playlistId !== "string" || parsed.playlistId === "")
        throw new InvalidOlderPostsCursor()
    if (parsed.pageToken !== undefined && typeof parsed.pageToken !== "string")
        throw new InvalidOlderPostsCursor()
    if (
        parsed.empty !== undefined &&
        (!Number.isInteger(parsed.empty) || parsed.empty < 0)
    )
        throw new InvalidOlderPostsCursor()
    return {
        playlistId: parsed.playlistId,
        ...(typeof parsed.pageToken === "string"
            ? { pageToken: parsed.pageToken }
            : {}),
        ...(parsed.empty ? { empty: parsed.empty } : {}),
    }
}

/** A public video; private and deleted ones have no publish date and are skipped. */
function toItem(item: PlaylistItem): FetchedFeedItem[] {
    const videoId = item.contentDetails?.videoId ?? ""
    const publishedAt = item.contentDetails?.videoPublishedAt
    if (!VIDEO_ID.test(videoId) || !publishedAt) return []
    return [
        {
            id: videoId,
            title: item.snippet?.title?.trim() ?? "",
            link: `https://www.youtube.com/watch?v=${videoId}`,
            pubDate: publishedAt,
            ...feedText(item.snippet?.description ?? ""),
            imageUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
        },
    ]
}
