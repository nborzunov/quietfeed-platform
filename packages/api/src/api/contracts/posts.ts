import { z } from "zod"
import { failure, isoDateTime, sourceKind } from "./common.js"

/*
 * Post lists: New posts, a Subscription, a Topic, Favorites and Later. They live with the
 * `/feed` routes and follow their convention: `userId` (query or body) must match
 * the session user (401 without a session, 403 otherwise).
 */

export const postListName = z.enum([
    "new",
    "subscription",
    "topic",
    "favorite",
    "later",
])

export const postListOrder = z.enum([
    "newest",
    "oldest",
    "favorited-newest",
    "favorited-oldest",
    "added-newest",
    "added-oldest",
])

/** Query flags arrive as text; only "1" turns one on. */
const flag = z
    .enum(["0", "1"])
    .optional()
    .transform((value) => value === "1")

/** Which list, and the filters that narrow it (Kind tab, title search, toolbar filters). */
export const postListQuery = z.object({
    userId: z.string(),
    list: postListName,
    /** The Subscription's Source, for `list=subscription`. */
    rssLink: z.string().min(1).optional(),
    /** The Topic, for `list=topic`: the Posts of every Subscription under it. */
    topicId: z.string().min(1).max(100).optional(),
    kind: sourceKind.optional(),
    search: z.string().max(500).optional(),
    unread: flag,
    favorites: flag,
    /** Show muted Posts too; Favorites and Later always hold theirs. */
    muted: flag,
    /** One Source within a collection. */
    source: z.string().min(1).optional(),
    /** How long Posts take, in Later; ones of unknown length are left out. */
    length: z.enum(["short", "medium", "long"]).optional(),
    /** Videos and episodes by how far the reader is, in Later. */
    progress: z.enum(["not-started", "in-progress"]).optional(),
})

/** Where the reader stopped a video or podcast, in whole seconds. */
export const playback = z.object({
    position: z.number().int().nonnegative(),
    duration: z.number().int().positive(),
})

/** A Post list row; the list never sends Post content. */
export const postSummary = z.object({
    postId: z.string(),
    rssLink: z.string(),
    title: z.string().optional(),
    link: z.string(),
    /** ISO time, or "" when the Source gave no readable date. */
    pubDate: z.string(),
    contentSnippet: z.string(),
    /** How long the Post takes, in seconds; absent while unknown. */
    lengthSeconds: z.number().int().positive().optional(),
    imageUrl: z.string().optional(),
    read: z.boolean(),
    favoriteAt: z.string().optional(),
    laterAt: z.string().optional(),
    playback: playback.optional(),
    sourceTitle: z.string().optional(),
    kind: sourceKind.optional(),
    sourceUnavailable: z.string().optional(),
    canSubscribe: z.boolean(),
    subscribed: z.boolean(),
    /** A short social Post: its title is only the start of its plain text. */
    short: z.boolean().optional(),
    /** Why the Post is muted for the reader; absent when it is not. */
    muted: z
        .discriminatedUnion("reason", [
            z.object({
                reason: z.literal("rule"),
                ruleId: z.string(),
                phrase: z.string(),
            }),
            /** A Short, by Hide Shorts. */
            z.object({ reason: z.literal("short") }),
        ])
        .optional(),
})

export const openedPost = postSummary.extend({
    content: z.string(),
    /** An RSS podcast episode's audio file, over https, on its host's own site. */
    audioUrl: z.string().optional(),
    /** The content is the whole article, loaded from the Post's page. */
    fullArticle: z.literal(true).optional(),
})

export type PostSummaryView = z.infer<typeof postSummary>
export type OpenedPostView = z.infer<typeof openedPost>
export type PostListName = z.infer<typeof postListName>
export type PostListOrderName = z.infer<typeof postListOrder>

export const POST_LIST_PAGE_SIZE = 50

/** One page of 50, newest first by default; pass `nextCursor` back as `cursor`. */
export const listPostsContract = {
    method: "GET",
    url: "/feed/posts",
    schema: {
        querystring: postListQuery.extend({
            order: postListOrder.optional(),
            cursor: z.string().min(1).optional(),
        }),
        response: {
            200: z.object({
                ok: z.literal(true),
                posts: z.array(postSummary),
                nextCursor: z.string().nullable(),
                /**
                 * Where the list ends so far: listing from it later returns
                 * Posts stored after the end since (older Posts that arrived).
                 */
                endCursor: z.string().nullable(),
                /** First page only: when the list loaded, for Mark all as read. */
                foundBefore: isoDateTime.optional(),
                /** First page only: Posts in the list with its filters. */
                count: z.number().int().nonnegative().optional(),
                /** First page only: Posts in the list without its filters. */
                listCount: z.number().int().nonnegative().optional(),
            }),
            400: failure,
        },
    },
} as const

/** Opening a Post loads its content. */
export const getPostContract = {
    method: "GET",
    url: "/feed/post",
    schema: {
        querystring: z.object({ userId: z.string(), postId: z.string() }),
        response: {
            200: z.object({ ok: z.literal(true), post: openedPost }),
            404: failure,
        },
    },
} as const

/**
 * The reader opened a Post (a list may load one ahead with `GET /feed/post`): when
 * its feed sends only summaries, its full article starts loading. `loading`: ask
 * again shortly; `ready`: `GET /feed/post` has it; `none`: the feed's text stays.
 */
export const askForArticleContract = {
    method: "POST",
    url: "/feed/post/article",
    schema: {
        body: z.object({ userId: z.string(), postId: z.string() }),
        response: {
            200: z.object({
                ok: z.literal(true),
                article: z.enum(["loading", "ready", "none"]),
            }),
            404: failure,
        },
    },
} as const

/**
 * Mark all as read: the unread Posts of New posts, a Subscription or a Topic, after its
 * filters, found before `foundBefore` (from the first page). Returns the batch
 * Undo names and how many Posts it changed.
 */
export const markListReadContract = {
    method: "POST",
    url: "/feed/posts/read",
    schema: {
        body: postListQuery
            .omit({
                unread: true,
                favorites: true,
                muted: true,
                length: true,
                progress: true,
            })
            .extend({
                favorites: z.boolean().optional(),
                foundBefore: isoDateTime,
            }),
        response: {
            200: z.object({
                ok: z.literal(true),
                batchId: z.string(),
                count: z.number().int().nonnegative(),
            }),
            400: failure,
        },
    },
} as const

export const UNREAD_AMONG_LIMIT = 500

/**
 * Which of these Posts are unread, for a page that shows Posts of many lists
 * and hears that many were read elsewhere. The others are read or gone.
 */
export const unreadAmongContract = {
    method: "POST",
    url: "/feed/posts/unread-among",
    schema: {
        body: z.object({
            userId: z.string(),
            postIds: z.array(z.string()).max(UNREAD_AMONG_LIMIT),
        }),
        response: {
            200: z.object({ ok: z.literal(true), unread: z.array(z.string()) }),
            400: failure,
        },
    },
} as const

/** Undo of Mark all as read: the Posts of that batch become unread again. */
export const markPostsUnreadContract = {
    method: "POST",
    url: "/feed/posts/unread",
    schema: {
        body: z.object({
            userId: z.string(),
            batchId: z.string().min(1).max(100),
        }),
        response: {
            200: z.object({
                ok: z.literal(true),
                count: z.number().int().nonnegative(),
            }),
            400: failure,
        },
    },
} as const

/** Sets a Post's read state; without `read`, the state toggles. */
export const setPostReadContract = {
    method: "POST",
    url: "/feed/items/read",
    schema: {
        body: z.object({
            userId: z.string(),
            postId: z.string(),
            read: z.boolean().optional(),
        }),
        response: {
            200: z.object({
                ok: z.literal(true),
                postId: z.string(),
                read: z.boolean(),
            }),
            400: failure,
            404: failure,
        },
    },
} as const

/** Puts a Post in Favorites or Later, or takes it out; a missing timestamp means out. */
export const toggleCollectionContract = {
    method: "POST",
    url: "/feed/items/collection",
    schema: {
        body: z.object({
            userId: z.string(),
            postId: z.string(),
            collection: z.enum(["favorite", "later"]),
        }),
        response: {
            200: z.object({
                ok: z.literal(true),
                postId: z.string(),
                favoriteAt: z.string().optional(),
                laterAt: z.string().optional(),
            }),
            404: failure,
        },
    },
} as const

/**
 * Saves where the reader stopped a video or podcast: at most every 10 seconds
 * while it plays, on pause and on leaving the Post. About 90% reads the Post.
 */
export const savePlaybackContract = {
    method: "POST",
    url: "/feed/items/playback",
    schema: {
        body: playback.extend({ userId: z.string(), postId: z.string() }),
        response: {
            200: z.object({
                ok: z.literal(true),
                postId: z.string(),
                read: z.boolean(),
                /** This save reached about 90% and read the Post. */
                finished: z.boolean(),
                playback,
            }),
            400: failure,
            404: failure,
        },
    },
} as const

/**
 * The reader reached the end of a Subscription's or a Topic's list: the next
 * page of each of its Sources still loading older Posts moves ahead of other
 * waiting pages (within the global rate limit). `loading` lists those Sources.
 */
export const reachListEndContract = {
    method: "POST",
    url: "/feed/posts/end",
    schema: {
        body: z.object({
            userId: z.string(),
            list: z.enum(["subscription", "topic"]),
            rssLink: z.string().min(1).optional(),
            topicId: z.string().min(1).max(100).optional(),
        }),
        response: {
            200: z.object({
                ok: z.literal(true),
                loading: z.array(z.string()),
            }),
            400: failure,
        },
    },
} as const
