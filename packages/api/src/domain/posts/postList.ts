import type { SourceKind } from "../sources/source.js"

/**
 * Post lists: New posts (unread Posts from all active Subscriptions), one
 * Subscription's Posts, a Topic's Posts (every Subscription under it; owner,
 * 2026-12-08: read Posts too, which the Unread filter hides),
 * Favorites and Later. Every list is read in pages of
 * `POST_PAGE_SIZE` with a keyset cursor on (sort time, Post id).
 */

export const POST_PAGE_SIZE = 50
/** Longer searches are cut to this many characters. */
export const MAX_POST_SEARCH_LENGTH = 200

export type PostListScope =
    | { list: "new" }
    | { list: "subscription"; rssLink: string }
    /** The Sources of every Subscription under the Topic (`TopicTree.subscriptionsUnder`). */
    | { list: "topic"; topicId: string; rssLinks: readonly string[] }
    | { list: "favorite" }
    | { list: "later" }

/** Complete orders: publication time for every list, plus each collection's own time. */
export const POST_LIST_ORDERS = [
    "newest",
    "oldest",
    "favorited-newest",
    "favorited-oldest",
    "added-newest",
    "added-oldest",
] as const

export type PostListOrder = (typeof POST_LIST_ORDERS)[number]

export type PostListFilters = {
    kind?: SourceKind
    /** Case-insensitive part of the title. */
    search?: string
    unreadOnly: boolean
    favoritesOnly: boolean
    /** Muted Posts too; Favorites and Later always hold theirs. */
    showMuted: boolean
    /** One Source's Posts within a collection. */
    rssLink?: string
    /** Later only: how long its Posts take; unknown lengths are left out. */
    length?: LengthRange
    /** Later only: its videos and episodes by how far the user is. */
    progress?: "not-started" | "in-progress"
}

/** Under 20 minutes, 20 to 60 minutes, and over an hour. */
export type LengthRange = "short" | "medium" | "long"

/** The seconds a range covers, both ends included. */
export const LENGTH_RANGES: Record<LengthRange, { from: number; to?: number }> =
    {
        short: { from: 0, to: 20 * 60 - 1 },
        medium: { from: 20 * 60, to: 60 * 60 },
        long: { from: 60 * 60 + 1 },
    }

export type PostList = {
    userId: string
    scope: PostListScope
    filters: PostListFilters
    order: PostListOrder
}

/** What decides whether a Post is in a list and where it sorts. */
export type PostListEntry = {
    id: string
    rssLink: string
    title: string
    kind?: SourceKind
    publishedAt?: Date
    discoveredAt?: Date
    read: boolean
    favoriteAt?: Date
    laterAt?: Date
    muted?: boolean
    lengthSeconds?: number
    /** Videos and episodes only (`playbackState`). */
    progress?: "not-started" | "in-progress" | "finished"
    /** The user has an active Subscription to the Post's Source. */
    subscribed: boolean
}

/** Keyset position: the sort time (null for an undated Post) and the Post id. */
export type PostListPosition = { at: Date | null; id: string }

export class InvalidPostList extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class CannotMarkListRead extends Error {
    constructor() {
        super("Only New posts, a Subscription or a Topic can be marked as read")
    }
}

/** Every list pages by publication time, newest first, unless an order says otherwise. */
const DEFAULT_ORDER: PostListOrder = "newest"

function orderFits(order: PostListOrder, scope: PostListScope): boolean {
    if (order.startsWith("favorited-")) return scope.list === "favorite"
    if (order.startsWith("added-")) return scope.list === "later"
    return true
}

export function postList(input: {
    userId: string
    scope: PostListScope
    filters?: Partial<PostListFilters>
    order?: PostListOrder
}): PostList {
    const order = input.order ?? DEFAULT_ORDER
    if (!orderFits(order, input.scope))
        throw new InvalidPostList(`"${order}" does not sort this list`)
    const search = input.filters?.search
        ?.trim()
        .slice(0, MAX_POST_SEARCH_LENGTH)
    const collection =
        input.scope.list === "favorite" || input.scope.list === "later"
    return {
        userId: input.userId,
        scope: input.scope,
        order,
        filters: {
            ...(input.filters?.kind ? { kind: input.filters.kind } : {}),
            ...(search ? { search } : {}),
            // New posts holds unread Posts only; Favorites ignore the Unread filter.
            unreadOnly:
                input.scope.list === "new" ||
                (input.scope.list !== "favorite" &&
                    (input.filters?.unreadOnly ?? false)),
            favoritesOnly:
                input.scope.list !== "favorite" &&
                (input.filters?.favoritesOnly ?? false),
            showMuted: collection || (input.filters?.showMuted ?? false),
            ...(collection && input.filters?.rssLink
                ? { rssLink: input.filters.rssLink }
                : {}),
            ...(input.scope.list === "later" && input.filters?.length
                ? { length: input.filters.length }
                : {}),
            ...(input.scope.list === "later" && input.filters?.progress
                ? { progress: input.filters.progress }
                : {}),
        },
    }
}

/**
 * Only Posts whose state differs from the default (`UserPost.isDefault`) can be
 * in the list: it holds unread Posts, Favorites or Later only. Such a list is
 * read from the stored states; any other one from its Sources' Posts.
 */
export function holdsChangedStatesOnly(list: PostList): boolean {
    return (
        list.scope.list === "favorite" ||
        list.scope.list === "later" ||
        list.filters.unreadOnly ||
        list.filters.favoritesOnly
    )
}

/** A Post without a Kind is an article (Posts Kind). */
export function kindOf(entry: Pick<PostListEntry, "kind">): SourceKind {
    return entry.kind ?? "posts"
}

function hasLength(
    range: LengthRange,
    { lengthSeconds }: Pick<PostListEntry, "lengthSeconds">,
): boolean {
    const { from, to = Infinity } = LENGTH_RANGES[range]
    return (
        lengthSeconds !== undefined &&
        lengthSeconds >= from &&
        lengthSeconds <= to
    )
}

/** The list's rule; the PostgreSQL repository mirrors it in SQL. */
export function isInPostList(list: PostList, entry: PostListEntry): boolean {
    const { scope, filters } = list
    const inScope =
        scope.list === "new"
            ? entry.subscribed
            : scope.list === "subscription"
              ? entry.subscribed && entry.rssLink === scope.rssLink
              : scope.list === "topic"
                ? entry.subscribed && scope.rssLinks.includes(entry.rssLink)
                : scope.list === "favorite"
                  ? entry.favoriteAt !== undefined
                  : entry.laterAt !== undefined
    return (
        inScope &&
        (filters.showMuted || !entry.muted) &&
        (!filters.unreadOnly || !entry.read) &&
        (!filters.favoritesOnly || entry.favoriteAt !== undefined) &&
        (!filters.kind || kindOf(entry) === filters.kind) &&
        (!filters.rssLink || entry.rssLink === filters.rssLink) &&
        (!filters.length || hasLength(filters.length, entry)) &&
        (!filters.progress || entry.progress === filters.progress) &&
        (!filters.search ||
            entry.title
                .toLocaleLowerCase()
                .includes(filters.search.toLocaleLowerCase()))
    )
}

export type PostListSort = {
    by: "published" | "favorited" | "added"
    direction: "desc" | "asc"
}

export function postListSort(order: PostListOrder): PostListSort {
    const direction = order.endsWith("oldest") ? "asc" : "desc"
    const by = order.startsWith("favorited-")
        ? "favorited"
        : order.startsWith("added-")
          ? "added"
          : "published"
    return { by, direction }
}

export function positionOf(
    order: PostListOrder,
    entry: Pick<PostListEntry, "id" | "publishedAt" | "favoriteAt" | "laterAt">,
): PostListPosition {
    const { by } = postListSort(order)
    const at =
        by === "favorited"
            ? entry.favoriteAt
            : by === "added"
              ? entry.laterAt
              : entry.publishedAt
    return { at: at ?? null, id: entry.id }
}

/** Sort time, then id, both in the order's direction; an undated Post is the oldest. */
export function comparePostListPositions(
    order: PostListOrder,
    left: PostListPosition,
    right: PostListPosition,
): number {
    const sign = postListSort(order).direction === "asc" ? 1 : -1
    const leftTime = left.at?.getTime() ?? Number.NEGATIVE_INFINITY
    const rightTime = right.at?.getTime() ?? Number.NEGATIVE_INFINITY
    if (leftTime !== rightTime) return leftTime < rightTime ? -sign : sign
    if (left.id === right.id) return 0
    return left.id < right.id ? -sign : sign
}

export function comparePostListEntries(order: PostListOrder) {
    return (left: PostListEntry, right: PostListEntry) =>
        comparePostListPositions(
            order,
            positionOf(order, left),
            positionOf(order, right),
        )
}

/**
 * A Post was found before a list loaded: its crawl stored it at or before that
 * moment, or before discovery times were recorded.
 */
export function foundBefore(
    entry: Pick<PostListEntry, "discoveredAt">,
    cutoff: Date,
): boolean {
    return (
        entry.discoveredAt === undefined ||
        entry.discoveredAt.getTime() <= cutoff.getTime()
    )
}

export type MarkAllAsRead = {
    /** The list with its filters, unread Posts only. */
    list: PostList
    foundBefore: Date
    covers(entry: PostListEntry): boolean
}

/**
 * Mark all as read marks the unread Posts the list shows after its filters, and
 * only those found before the list loaded, so a Post that arrived since is never
 * marked unseen. Works for New posts, a Subscription and a Topic, not for
 * collections. Undo restores the latest marking that changed something; a
 * reader's earlier markings can no longer be undone, as the reader offers one
 * Undo at a time.
 */
export function markAllAsRead(list: PostList, cutoff: Date): MarkAllAsRead {
    if (list.scope.list === "favorite" || list.scope.list === "later")
        throw new CannotMarkListRead()
    const unread: PostList = {
        ...list,
        filters: { ...list.filters, unreadOnly: true },
    }
    return {
        list: unread,
        foundBefore: cutoff,
        covers: (entry) =>
            isInPostList(unread, entry) && foundBefore(entry, cutoff),
    }
}
