import { z } from "zod"
import { PARTIAL_HISTORIES } from "../../domain/sources/sourceLink.js"
import { SOURCE_HISTORY_STATES } from "../../domain/sources/sourceHistory.js"
import { failure, sourceKind } from "./common.js"

/*
 * Adding, listing, refreshing and removing Subscriptions. They live with the
 * `/feed` routes and follow their convention: `userId` (query or body) must match
 * the session user (401 without a session, 403 otherwise).
 */

/** A Source as the reader named it: any link the API can resolve to one. */
const sourceLink = z.object({
    userId: z.string(),
    rawRssLink: z.string(),
})

/** The part of a Source's refresh state readers see; times are epoch milliseconds. */
export const refreshState = z.object({
    retryAt: z.number().optional(),
    /** A stable code for the last failed refresh, never the stored error text. */
    error: z.string().optional(),
    dueAt: z.number().optional(),
    manualAt: z.number().optional(),
})

export const olderPostsState = z.enum(SOURCE_HISTORY_STATES)

/** A Subscription in the reader's list, with its counts. */
export const timelineFeed = z.object({
    rssLink: z.string(),
    feedTitle: z.string().optional(),
    kind: sourceKind.optional(),
    imageUrl: z.string().optional(),
    lastFetchAt: z.string().optional(),
    refresh: refreshState.optional(),
    latestPostAt: z.string().optional(),
    subscribedAt: z.string().optional(),
    postCount: z.number(),
    unreadCount: z.number(),
    notify: z.boolean(),
    notifyEmail: z.boolean(),
    notifyPush: z.boolean(),
    /** Loading the Source's older Posts; `loading` shows as refreshing. */
    olderPosts: olderPostsState.optional(),
    /** The platform keeps only part of the Source's history. */
    partialHistory: z.enum(PARTIAL_HISTORIES).optional(),
    /** Hide Shorts; only for a Source that may hold Shorts. */
    hideShorts: z.boolean().optional(),
})

export const previewPost = z.object({
    postId: z.string(),
    title: z.string(),
    link: z.string(),
    pubDate: z.string(),
    contentSnippet: z.string(),
    imageUrl: z.string().optional(),
})

export type TimelineFeedView = z.infer<typeof timelineFeed>
export type PreviewPostView = z.infer<typeof previewPost>

/** Every active Subscription. */
export const getTimelineContract = {
    method: "GET",
    url: "/feed",
    schema: {
        querystring: z.object({ userId: z.string() }),
        response: {
            200: z.object({
                ok: z.literal(true),
                feeds: z.array(timelineFeed),
            }),
        },
    },
} as const

/** One of the feeds a pasted web page offers; previewed by its link. */
export const feedChoice = z.object({ title: z.string(), link: z.string() })

/** Reads a Source before subscribing, or lists the feeds of a page that offers several. Limited per reader: 429 says when to try again. */
export const previewFeedContract = {
    method: "POST",
    url: "/feed/preview",
    schema: {
        body: sourceLink,
        response: {
            200: z.union([
                z.object({
                    ok: z.literal(true),
                    rssLink: z.string(),
                    feedTitle: z.string().optional(),
                    kind: sourceKind.optional(),
                    lastFetchAt: z.string().optional(),
                    posts: z.array(previewPost),
                }),
                z.object({
                    ok: z.literal(true),
                    choices: z.array(feedChoice),
                }),
            ]),
            400: failure,
            422: failure,
            429: failure.extend({ retryAt: z.string() }),
        },
    },
} as const

/** Follows a previewed Source; `rssLink` is its canonical link. Limited like the preview, counted apart. */
export const subscribeContract = {
    method: "POST",
    url: "/feed",
    schema: {
        body: sourceLink,
        response: {
            200: z.object({ ok: z.literal(true), rssLink: z.string() }),
            400: failure,
            409: failure,
            422: failure,
            429: failure.extend({ retryAt: z.string() }),
        },
    },
} as const

export const unsubscribeContract = {
    method: "DELETE",
    url: "/feed",
    schema: {
        querystring: sourceLink,
        response: {
            200: z.object({ ok: z.literal(true), rssLink: z.string() }),
            400: failure,
        },
    },
} as const

/** The reader's own refresh of a followed Source. */
export const refreshFeedContract = {
    method: "POST",
    url: "/feed/refresh",
    schema: {
        body: sourceLink,
        response: {
            200: z.object({
                ok: z.literal(true),
                lastFetchAt: z.string().optional(),
                refresh: refreshState.optional(),
            }),
        },
    },
} as const
