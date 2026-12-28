import {
    and,
    asc,
    desc,
    eq,
    exists,
    gt,
    gte,
    ilike,
    inArray,
    isNotNull,
    isNull,
    lte,
    ne,
    notExists,
    or,
    sql,
    type SQL,
} from "drizzle-orm"
import { alias, type PgUpdateSetSource } from "drizzle-orm/pg-core"
import type { Page, PageRequest } from "../../domain/pagination.js"
import {
    holdsChangedStatesOnly,
    LENGTH_RANGES,
    positionOf,
    postListSort,
    type LengthRange,
    type MarkAllAsRead,
    type PostList,
    type PostListPosition,
} from "../../domain/posts/postList.js"
import type { SearchVisibility } from "../../domain/search/postSearchIndex.js"
import type { SourceKind } from "../../domain/sources/source.js"
import {
    UserPost,
    type Mute,
    type SavedPlayback,
} from "../../domain/userPosts/userPost.js"
import type {
    CollectionPost,
    ListedPage,
    ListedPost,
    UnreadPost,
    UserPostRepository,
} from "../../domain/userPosts/userPostRepository.js"
import { batches } from "../db/batches.js"
import { decodeNullablePageCursor, encodePageCursor } from "../db/pageCursor.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import {
    muteRules,
    posts,
    sources,
    subscriptions,
    userPosts,
} from "../db/schema.js"
import { toPost, toPostSummary } from "../posts/postgresPostRepository.js"
import { toSource } from "../sources/postgresSourceRepository.js"

// Drizzle uses the first selected column to detect a missing left-joined row.
export const joinedUserPostColumns = {
    userId: userPosts.userId,
    postId: userPosts.postId,
    rssLink: userPosts.rssLink,
    readState: userPosts.readState,
    favoriteAt: userPosts.favoriteAt,
    laterAt: userPosts.laterAt,
    playbackPosition: userPosts.playbackPosition,
    playbackDuration: userPosts.playbackDuration,
    playbackUpdatedAt: userPosts.playbackUpdatedAt,
    mutedAt: userPosts.mutedAt,
    muteReason: userPosts.muteReason,
    muteRuleId: userPosts.muteRuleId,
}

/** The phrase of the rule that muted the joined UserPost. */
const mutePhrase = sql<
    string | null
>`(select ${muteRules.phrase} from ${muteRules} where ${muteRules.id} = ${userPosts.muteRuleId})`

const phrased = (phrase: string | null) =>
    phrase === null ? {} : { mutePhrase: phrase }

/** The columns of a row that is not muted. */
const NOT_MUTED = { mutedAt: null, muteReason: null, muteRuleId: null }

function muteColumns(mute: Mute | undefined) {
    if (!mute) return NOT_MUTED
    return {
        mutedAt: mute.at,
        muteReason: mute.kind,
        muteRuleId: mute.kind === "rule" ? mute.ruleId : null,
    }
}

function toReadState(value: string): "read" | "unread" {
    if (value === "read" || value === "unread") return value
    throw new Error(`Unexpected read state "${value}"`)
}

export function toUserPost(
    row: Pick<
        typeof userPosts.$inferSelect,
        | "userId"
        | "postId"
        | "rssLink"
        | "readState"
        | "favoriteAt"
        | "laterAt"
        | "playbackPosition"
        | "playbackDuration"
        | "playbackUpdatedAt"
        | "mutedAt"
        | "muteReason"
        | "muteRuleId"
    >,
): UserPost {
    return new UserPost({
        userId: row.userId,
        postId: row.postId,
        rssLink: row.rssLink,
        readState: toReadState(row.readState),
        favoriteAt: row.favoriteAt ?? undefined,
        laterAt: row.laterAt ?? undefined,
        playback: toPlayback(row),
        mute: toMute(row),
    })
}

function toMute(
    row: Pick<
        typeof userPosts.$inferSelect,
        "mutedAt" | "muteReason" | "muteRuleId"
    >,
): Mute | undefined {
    if (!row.mutedAt) return undefined
    if (row.muteReason === "short") return { kind: "short", at: row.mutedAt }
    if (!row.muteRuleId) throw new Error("A Post is muted by no rule")
    return { kind: "rule", ruleId: row.muteRuleId, at: row.mutedAt }
}

/** A saved position needs all three columns; anything less is no position. */
function toPlayback(
    row: Pick<
        typeof userPosts.$inferSelect,
        "playbackPosition" | "playbackDuration" | "playbackUpdatedAt"
    >,
): SavedPlayback | undefined {
    const { playbackPosition, playbackDuration, playbackUpdatedAt } = row
    if (
        playbackPosition === null ||
        playbackDuration === null ||
        playbackUpdatedAt === null ||
        playbackPosition > playbackDuration
    )
        return undefined
    return {
        position: playbackPosition,
        duration: playbackDuration,
        updatedAt: playbackUpdatedAt,
    }
}

/** A UserPost's row and its owner's Subscription to the same Source. */
const sameSubscription = and(
    eq(subscriptions.userId, userPosts.userId),
    eq(subscriptions.rssLink, userPosts.rssLink),
)

/** The Subscription is active: not removed. */
const isActiveSubscription = isNull(subscriptions.removedAt)

/**
 * Joins a UserPost to its owner's active Subscription. Post list queries join
 * the Post, its Source (always present: a foreign key) and this Subscription
 * (absent when unsubscribed).
 */
const activeSubscription = and(sameSubscription, isActiveSubscription)

/** `%`, `_` and `\` match themselves in a title search. */
function containing(text: string): string {
    return `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
}

/** Sources of a Kind; one whose Kind is not known yet counts as Posts. */
function ofKind(kind: SourceKind | undefined): SQL | undefined {
    if (!kind) return undefined
    return kind === "posts"
        ? or(isNull(sources.kind), eq(sources.kind, "posts"))
        : eq(sources.kind, kind)
}

/** Muted Posts need leaving out; a muted Post is read, so an unread list has none. */
function hidesMuted({ filters }: PostList): boolean {
    return !filters.showMuted && !filters.unreadOnly
}

function ofLength(range: LengthRange): SQL | undefined {
    const { from, to } = LENGTH_RANGES[range]
    return and(
        gte(posts.lengthSeconds, from),
        to === undefined ? undefined : lte(posts.lengthSeconds, to),
    )
}

/** SQL form of `playbackState` (domain/userPosts/playback.ts), over 90% as tenths. */
function atProgress(progress: "not-started" | "in-progress"): SQL | undefined {
    const { playbackPosition: position, playbackDuration: duration } = userPosts
    const saved = sql`${position} > 0 and ${position} <= ${duration}`
    return and(
        inArray(sources.kind, ["video", "podcast"]),
        progress === "in-progress"
            ? sql`${saved} and ${position}::bigint * 10 < ${duration}::bigint * 9`
            : sql`(${saved}) is not true`,
    )
}

/** SQL form of the domain rule `isInPostList` (domain/posts/postList.ts). */
function inPostList(list: PostList): SQL | undefined {
    const { scope, filters } = list
    const subscribed = isNotNull(subscriptions.userId)
    return and(
        eq(userPosts.userId, list.userId),
        scope.list === "new"
            ? subscribed
            : scope.list === "subscription"
              ? and(subscribed, eq(userPosts.rssLink, scope.rssLink))
              : scope.list === "topic"
                ? scope.rssLinks.length > 0
                    ? and(
                          subscribed,
                          inArray(userPosts.rssLink, [...scope.rssLinks]),
                      )
                    : sql`false`
                : scope.list === "favorite"
                  ? isNotNull(userPosts.favoriteAt)
                  : isNotNull(userPosts.laterAt),
        hidesMuted(list) ? isNull(userPosts.mutedAt) : undefined,
        filters.unreadOnly ? eq(userPosts.readState, "unread") : undefined,
        filters.favoritesOnly ? isNotNull(userPosts.favoriteAt) : undefined,
        ofKind(filters.kind),
        filters.rssLink ? eq(userPosts.rssLink, filters.rssLink) : undefined,
        filters.length ? ofLength(filters.length) : undefined,
        filters.progress ? atProgress(filters.progress) : undefined,
        filters.search
            ? ilike(posts.title, containing(filters.search))
            : undefined,
    )
}

/** The sort time of a list; an undated Post sorts as the oldest. */
function sortTime(list: PostList): SQL {
    const { by } = postListSort(list.order)
    if (by === "favorited") return sql`${userPosts.favoriteAt}`
    if (by === "added") return sql`${userPosts.laterAt}`
    return sql`coalesce(${posts.pubDate}, '-infinity'::timestamptz)`
}

function afterPosition(list: PostList, position: PostListPosition): SQL {
    const at = position.at?.toISOString() ?? "-infinity"
    const later = postListSort(list.order).direction === "asc"
    return later
        ? sql`(${sortTime(list)}, ${posts.id}) > (${at}::timestamptz, ${position.id})`
        : sql`(${sortTime(list)}, ${posts.id}) < (${at}::timestamptz, ${position.id})`
}

/**
 * SQL form of `UserPost.isDefault` for a stored row. A row the latest Mark all
 * as read made read keeps its batch for Undo, so it stays until another read
 * change or the user's next Mark all as read (`releaseBatches`).
 */
const isDefaultState = and(
    eq(userPosts.readState, "read"),
    isNull(userPosts.favoriteAt),
    isNull(userPosts.laterAt),
    // The playback check makes the other playback columns empty with it.
    isNull(userPosts.playbackPosition),
    isNull(userPosts.mutedAt),
)
const isDefaultRow = and(isDefaultState, isNull(userPosts.readBatch))

const feedSubscription = alias(subscriptions, "feed_subscription")
const storedUserPost = alias(userPosts, "stored_user_post")

/** The user's stored row for the Post in the enclosing query, if any. */
function storedRowOf(userId: string): SQL {
    return and(eq(userPosts.userId, userId), eq(userPosts.postId, posts.id))!
}

/** The user follows the Source of the Post in the enclosing query. */
function followsSourceOf(userId: string): SQL {
    return and(
        eq(subscriptions.userId, userId),
        eq(subscriptions.rssLink, posts.rssLink),
        isActiveSubscription,
    )!
}

/** A left-joined stored row, or the default state when there is none. */
function stateOf(
    userId: string,
    row: Parameters<typeof toUserPost>[0] | null,
    post: { id: string; rssLink: string },
): UserPost {
    return row
        ? toUserPost(row)
        : UserPost.byDefault({ userId, postId: post.id, rssLink: post.rssLink })
}

/** Columns a Post list row shows: no content, only its first image tag. */
const listedPostColumns = {
    id: posts.id,
    rssLink: posts.rssLink,
    title: posts.title,
    link: posts.link,
    pubDate: posts.pubDate,
    contentSnippet: posts.contentSnippet,
    imageUrl: posts.imageUrl,
    discoveredAt: posts.discoveredAt,
    lengthSeconds: posts.lengthSeconds,
    // The first <img> tag, so rows keep a thumbnail without the content.
    leadImageTag: sql<
        string | null
    >`substring(${posts.content} from '<[iI][mM][gG][^>]*>')`,
}

export class PostgresUserPostRepository implements UserPostRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async listPage(list: PostList, page: PageRequest): Promise<ListedPage> {
        const after = page.cursor
            ? decodeNullablePageCursor(page.cursor)
            : undefined
        const rows =
            list.scope.list === "favorite" || list.scope.list === "later"
                ? await this.collectionPage(list, page.limit, after)
                : await this.mergedPage(list, page.limit, after)
        const items = rows.slice(0, page.limit)
        const last = items.at(-1)
        const endCursor = last
            ? encodePageCursor(
                  positionOf(list.order, {
                      id: last.post.id,
                      publishedAt: last.post.publishedAt,
                      favoriteAt: last.userPost.favoriteAt,
                      laterAt: last.userPost.laterAt,
                  }),
              )
            : (page.cursor ?? null)
        return {
            items,
            nextCursor: rows.length > page.limit ? endCursor : null,
            endCursor,
        }
    }

    /** Favorites and Later: the user's rows, from any Source, subscribed or not. */
    private async collectionPage(
        list: PostList,
        limit: number,
        after: PostListPosition | undefined,
    ): Promise<ListedPost[]> {
        const direction =
            postListSort(list.order).direction === "asc" ? asc : desc
        const rows = await this.database.current
            .select({
                userPost: joinedUserPostColumns,
                post: listedPostColumns,
                source: sources,
                subscribed: sql<boolean>`${subscriptions.userId} is not null`,
                mutePhrase,
            })
            .from(userPosts)
            .innerJoin(posts, eq(posts.id, userPosts.postId))
            .innerJoin(sources, eq(sources.rssLink, posts.rssLink))
            .leftJoin(subscriptions, activeSubscription)
            .where(and(inPostList(list), after && afterPosition(list, after)))
            .orderBy(direction(sortTime(list)), direction(posts.id))
            .limit(limit + 1)
        return rows.map((row) => ({
            userPost: toUserPost(row.userPost),
            post: toPostSummary(row.post),
            source: toSource(row.source),
            subscribed: row.subscribed,
            ...phrased(row.mutePhrase),
        }))
    }

    /**
     * The Sources a list reads: the user's active Subscriptions in its scope,
     * of the Kind its filter asks for.
     */
    private feedSources(list: PostList) {
        const { scope, filters } = list
        return this.database.current
            .select({ rssLink: subscriptions.rssLink })
            .from(subscriptions)
            .innerJoin(sources, eq(sources.rssLink, subscriptions.rssLink))
            .where(
                and(
                    eq(subscriptions.userId, list.userId),
                    isActiveSubscription,
                    scope.list === "subscription"
                        ? eq(subscriptions.rssLink, scope.rssLink)
                        : scope.list === "topic"
                          ? scope.rssLinks.length > 0
                              ? inArray(subscriptions.rssLink, [
                                    ...scope.rssLinks,
                                ])
                              : sql`false`
                          : undefined,
                    ofKind(filters.kind),
                ),
            )
            .as("feed")
    }

    /**
     * New posts, a Subscription and a Topic: each followed Source contributes
     * only its next page, read through its publication-time index (or, when
     * the list needs a stored state such as unread, through the user's rows
     * for that Source), and the pages are merged. The cost grows with the
     * number of Subscriptions times the page size, never with how many Posts
     * a Source has. A Post without a stored row has the default state.
     */
    private async mergedPage(
        list: PostList,
        limit: number,
        after: PostListPosition | undefined,
    ): Promise<ListedPost[]> {
        const db = this.database.current
        const { userId, filters } = list
        const direction =
            postListSort(list.order).direction === "asc" ? asc : desc
        const at = sortTime(list)
        const feed = this.feedSources(list)
        const pageFilters = and(
            filters.search
                ? ilike(posts.title, containing(filters.search))
                : undefined,
            after && afterPosition(list, after),
        )
        const sourcePage = (
            holdsChangedStatesOnly(list)
                ? db
                      .select({ id: posts.id, at: at.as("at") })
                      .from(userPosts)
                      .innerJoin(posts, eq(posts.id, userPosts.postId))
                      .where(
                          and(
                              eq(userPosts.userId, userId),
                              eq(userPosts.rssLink, feed.rssLink),
                              hidesMuted(list)
                                  ? isNull(userPosts.mutedAt)
                                  : undefined,
                              filters.unreadOnly
                                  ? eq(userPosts.readState, "unread")
                                  : undefined,
                              filters.favoritesOnly
                                  ? isNotNull(userPosts.favoriteAt)
                                  : undefined,
                              pageFilters,
                          ),
                      )
                : db
                      .select({ id: posts.id, at: at.as("at") })
                      .from(posts)
                      .where(
                          and(
                              eq(posts.rssLink, feed.rssLink),
                              filters.showMuted
                                  ? undefined
                                  : this.notMuted(userId),
                              pageFilters,
                          ),
                      )
        )
            .orderBy(direction(at), direction(posts.id))
            .limit(limit + 1)
            .as("source_page")
        const merged = db
            .select({ id: sourcePage.id, at: sourcePage.at })
            .from(feed)
            .crossJoinLateral(sourcePage)
            .orderBy(direction(sourcePage.at), direction(sourcePage.id))
            .limit(limit + 1)
            .as("merged")
        const rows = await db
            .select({
                userPost: joinedUserPostColumns,
                post: listedPostColumns,
                source: sources,
                mutePhrase,
            })
            .from(merged)
            .innerJoin(posts, eq(posts.id, merged.id))
            .innerJoin(sources, eq(sources.rssLink, posts.rssLink))
            .leftJoin(userPosts, storedRowOf(userId))
            .orderBy(direction(merged.at), direction(merged.id))
        return rows.map((row) => ({
            userPost: stateOf(userId, row.userPost, row.post),
            post: toPostSummary(row.post),
            source: toSource(row.source),
            // Only followed Sources contribute.
            subscribed: true,
            ...phrased(row.mutePhrase),
        }))
    }

    /** The Post in the enclosing query has no muted row of the user's. */
    private notMuted(userId: string): SQL {
        return notExists(
            this.database.current
                .select({ one: sql`1` })
                .from(storedUserPost)
                .where(
                    and(
                        eq(storedUserPost.userId, userId),
                        eq(storedUserPost.rssLink, posts.rssLink),
                        eq(storedUserPost.postId, posts.id),
                        isNotNull(storedUserPost.mutedAt),
                    ),
                ),
        )
    }

    async countList(list: PostList): Promise<number> {
        if (holdsChangedStatesOnly(list)) {
            const [row] = await this.database.current
                .select({
                    count: sql<number>`cast(count(*) as int)`,
                })
                .from(userPosts)
                .innerJoin(posts, eq(posts.id, userPosts.postId))
                .innerJoin(sources, eq(sources.rssLink, posts.rssLink))
                .leftJoin(subscriptions, activeSubscription)
                .where(inPostList(list))
            return row?.count ?? 0
        }
        const db = this.database.current
        const feed = this.feedSources(list)
        const inTitle = list.filters.search
            ? ilike(posts.title, containing(list.filters.search))
            : undefined
        const all = db
            .select({ count: sql<number>`count(*)` })
            .from(feed)
            .innerJoin(posts, eq(posts.rssLink, feed.rssLink))
            .where(inTitle)
        // Subtracted: asking each Post whether it is muted would cost far more.
        const muted = db
            .select({ count: sql<number>`count(*)` })
            .from(feed)
            .innerJoin(
                userPosts,
                and(
                    eq(userPosts.userId, list.userId),
                    eq(userPosts.rssLink, feed.rssLink),
                    isNotNull(userPosts.mutedAt),
                ),
            )
            .innerJoin(posts, eq(posts.id, userPosts.postId))
            .where(inTitle)
        const count = list.filters.showMuted
            ? sql`(${all})`
            : sql`(${all}) - (${muted})`
        const { rows } = await db.execute<{ count: number }>(
            sql`select cast(${count} as int) as count`,
        )
        return rows[0]?.count ?? 0
    }

    async searchableBy(
        userId: string,
        filters: { kind?: SourceKind; rssLink?: string },
    ): Promise<SearchVisibility> {
        const db = this.database.current
        const [followed, saved] = await Promise.all([
            db
                .select({ rssLink: subscriptions.rssLink })
                .from(subscriptions)
                .innerJoin(sources, eq(sources.rssLink, subscriptions.rssLink))
                .where(
                    and(
                        eq(subscriptions.userId, userId),
                        isActiveSubscription,
                        ofKind(filters.kind),
                        filters.rssLink
                            ? eq(subscriptions.rssLink, filters.rssLink)
                            : undefined,
                    ),
                ),
            db
                .select({ postId: userPosts.postId })
                .from(userPosts)
                .innerJoin(sources, eq(sources.rssLink, userPosts.rssLink))
                .leftJoin(subscriptions, activeSubscription)
                .where(
                    and(
                        eq(userPosts.userId, userId),
                        or(
                            isNotNull(userPosts.favoriteAt),
                            isNotNull(userPosts.laterAt),
                        ),
                        isNull(subscriptions.userId),
                        ofKind(filters.kind),
                        filters.rssLink
                            ? eq(userPosts.rssLink, filters.rssLink)
                            : undefined,
                    ),
                ),
        ])
        return {
            rssLinks: followed.map(({ rssLink }) => rssLink),
            postIds: saved.map(({ postId }) => postId),
        }
    }

    async listByIds(userId: string, postIds: string[]): Promise<ListedPost[]> {
        if (postIds.length === 0) return []
        const rows = await this.database.current
            .select({
                userPost: joinedUserPostColumns,
                post: listedPostColumns,
                source: sources,
                subscribed: sql<boolean>`${subscriptions.userId} is not null`,
                mutePhrase,
            })
            .from(posts)
            .innerJoin(sources, eq(sources.rssLink, posts.rssLink))
            .leftJoin(userPosts, storedRowOf(userId))
            .leftJoin(subscriptions, followsSourceOf(userId))
            .where(inArray(posts.id, postIds))
        return rows.map((row) => ({
            userPost: stateOf(userId, row.userPost, row.post),
            post: toPostSummary(row.post),
            source: toSource(row.source),
            subscribed: row.subscribed,
            ...phrased(row.mutePhrase),
        }))
    }

    /**
     * The Post is in the user's feed (`UserPostRepository`): they hold a stored
     * state for it, or the SQL form of `followedWhenFound`
     * (domain/userPosts/postDistribution.ts) holds for its Source. Reads `posts`
     * from the enclosing query.
     */
    private inReadersFeed(userId: string): SQL {
        const db = this.database.current
        return or(
            exists(
                db
                    .select({ one: sql`1` })
                    .from(storedUserPost)
                    .where(
                        and(
                            eq(storedUserPost.userId, userId),
                            eq(storedUserPost.postId, posts.id),
                        ),
                    ),
            ),
            exists(
                db
                    .select({ one: sql`1` })
                    .from(feedSubscription)
                    .where(
                        and(
                            eq(feedSubscription.userId, userId),
                            eq(feedSubscription.rssLink, posts.rssLink),
                            or(
                                isNull(feedSubscription.removedAt),
                                isNull(posts.discoveredAt),
                                lte(
                                    posts.discoveredAt,
                                    feedSubscription.removedAt,
                                ),
                            ),
                        ),
                    ),
            ),
        )!
    }

    async findWithPost(
        userId: string,
        postId: string,
    ): Promise<CollectionPost | null> {
        const [row] = await this.database.current
            .select({
                userPost: joinedUserPostColumns,
                post: posts,
                source: sources,
                subscribed: sql<boolean>`${subscriptions.userId} is not null`,
                mutePhrase,
            })
            .from(posts)
            .innerJoin(sources, eq(sources.rssLink, posts.rssLink))
            .leftJoin(userPosts, storedRowOf(userId))
            .leftJoin(subscriptions, followsSourceOf(userId))
            .where(and(eq(posts.id, postId), this.inReadersFeed(userId)))
            .limit(1)
        if (!row) return null
        return {
            userPost: stateOf(userId, row.userPost, row.post),
            post: toPost(row.post),
            source: toSource(row.source),
            subscribed: row.subscribed,
            ...phrased(row.mutePhrase),
        }
    }

    async markAllRead(
        marking: MarkAllAsRead,
        batchId: string,
    ): Promise<UserPost[]> {
        const covered = this.database.current
            .select({ postId: userPosts.postId })
            .from(userPosts)
            .innerJoin(posts, eq(posts.id, userPosts.postId))
            .innerJoin(sources, eq(sources.rssLink, posts.rssLink))
            .leftJoin(subscriptions, activeSubscription)
            .where(
                and(
                    inPostList(marking.list),
                    or(
                        isNull(posts.discoveredAt),
                        lte(posts.discoveredAt, marking.foundBefore),
                    ),
                ),
            )
        const userId = marking.list.userId
        return this.database.transaction(async () => {
            const rows = await this.database.current
                .update(userPosts)
                .set({ readState: "read", readBatch: batchId })
                .where(
                    and(
                        eq(userPosts.userId, userId),
                        eq(userPosts.readState, "unread"),
                        inArray(userPosts.postId, covered),
                    ),
                )
                .returning()
            if (rows.length > 0) await this.releaseBatches(userId, batchId)
            return rows.map(toUserPost)
        })
    }

    /**
     * Only the latest Mark all as read that changed something can be undone
     * (`markAllAsRead`): earlier batches stop holding their rows, and rows
     * they kept only for Undo go.
     */
    private async releaseBatches(userId: string, latest: string) {
        const batched = and(
            eq(userPosts.userId, userId),
            isNotNull(userPosts.readBatch),
            ne(userPosts.readBatch, latest),
        )
        await this.database.current
            .delete(userPosts)
            .where(and(batched, isDefaultState))
        await this.database.current
            .update(userPosts)
            .set({ readBatch: null })
            .where(batched)
    }

    async markUnread(userId: string, batchId: string): Promise<UserPost[]> {
        const rows = await this.database.current
            .update(userPosts)
            .set({ readState: "unread", readBatch: null, ...NOT_MUTED })
            .where(
                and(
                    eq(userPosts.userId, userId),
                    eq(userPosts.readState, "read"),
                    eq(userPosts.readBatch, batchId),
                ),
            )
            .returning()
        return rows.map(toUserPost)
    }

    async unreadPage(
        userId: string,
        rssLinks: readonly string[] | undefined,
        page: { withContent: boolean; afterId?: string; limit: number },
    ): Promise<UnreadPost[]> {
        if (rssLinks?.length === 0) return []
        const rows = await this.database.current
            .select({
                id: posts.id,
                title: posts.title,
                link: posts.link,
                isShort: posts.isShort,
                content: page.withContent
                    ? posts.content
                    : sql<string | null>`null`,
            })
            .from(userPosts)
            .innerJoin(subscriptions, activeSubscription)
            .innerJoin(posts, eq(posts.id, userPosts.postId))
            .where(
                and(
                    eq(userPosts.userId, userId),
                    eq(userPosts.readState, "unread"),
                    rssLinks && inArray(userPosts.rssLink, [...rssLinks]),
                    page.afterId === undefined
                        ? undefined
                        : gt(posts.id, page.afterId),
                ),
            )
            .orderBy(asc(posts.id))
            .limit(page.limit)
        return rows.map(({ content, ...post }) => ({
            ...post,
            ...(content === null ? {} : { content }),
        }))
    }

    async muteUnread(
        userId: string,
        postIds: readonly string[],
        mute: Mute,
        batchId: string,
    ): Promise<UserPost[]> {
        return this.database.transaction(async () => {
            const changed: UserPost[] = []
            for (const ids of batches([...postIds])) {
                const rows = await this.database.current
                    .update(userPosts)
                    .set({
                        readState: "read",
                        readBatch: batchId,
                        ...muteColumns(mute),
                    })
                    .where(
                        and(
                            eq(userPosts.userId, userId),
                            eq(userPosts.readState, "unread"),
                            inArray(userPosts.postId, ids),
                        ),
                    )
                    .returning()
                changed.push(...rows.map(toUserPost))
            }
            if (changed.length > 0) await this.releaseBatches(userId, batchId)
            return changed
        })
    }

    async unmute(userId: string, postId: string): Promise<UserPost | null> {
        const [changed] = await this.clearMute(
            and(eq(userPosts.userId, userId), eq(userPosts.postId, postId)),
        )
        return changed ?? this.find(userId, postId)
    }

    unmuteAll(
        userId: string,
        muted: { ruleId: string } | { shortsOf: string },
    ): Promise<UserPost[]> {
        return this.clearMute(
            and(
                eq(userPosts.userId, userId),
                "ruleId" in muted
                    ? eq(userPosts.muteRuleId, muted.ruleId)
                    : and(
                          eq(userPosts.muteReason, "short"),
                          eq(userPosts.rssLink, muted.shortsOf),
                      ),
            ),
        )
    }

    /** Unmutes the rows; ones that are then equal to the default go. */
    private async clearMute(which: SQL | undefined): Promise<UserPost[]> {
        return this.database.transaction(async () => {
            const rows = await this.database.current
                .update(userPosts)
                .set({ ...NOT_MUTED, readBatch: null })
                .where(and(which, isNotNull(userPosts.mutedAt)))
                .returning()
            const changed = rows.map(toUserPost)
            const [first] = changed
            const gone = changed.flatMap((row) =>
                row.isDefault ? [row.postId] : [],
            )
            for (const ids of batches(gone))
                await this.database.current
                    .delete(userPosts)
                    .where(
                        and(
                            eq(userPosts.userId, first!.userId),
                            inArray(userPosts.postId, ids),
                            isDefaultRow,
                        ),
                    )
            return changed
        })
    }

    async setRead(
        userId: string,
        postId: string,
        read: boolean,
    ): Promise<UserPost | null> {
        if (!read)
            return this.upsert(
                userId,
                postId,
                { readState: "unread" },
                { readState: "unread", readBatch: null, ...NOT_MUTED },
            )
        // Reading writes only over a stored row: with none the Post is already read.
        const [row] = await this.database.current
            .update(userPosts)
            .set({ readState: "read", readBatch: null })
            .where(
                and(eq(userPosts.userId, userId), eq(userPosts.postId, postId)),
            )
            .returning()
        if (!row) return this.find(userId, postId)
        return this.storedOrDropped(toUserPost(row))
    }

    async savePlayback(
        userId: string,
        postId: string,
        record: (current: UserPost) => UserPost,
    ): Promise<UserPost | null> {
        return this.database.transaction(async () => {
            const locked = () =>
                this.database.current
                    .select()
                    .from(userPosts)
                    .where(
                        and(
                            eq(userPosts.userId, userId),
                            eq(userPosts.postId, postId),
                        ),
                    )
                    .for("update")
            let [row] = await locked()
            if (!row) {
                // Store the default first, so `record` runs on a locked row
                // that no other write can change before this one saves.
                await this.database.current
                    .insert(userPosts)
                    .select(this.stateFromDefault(userId, postId, {}))
                    .onConflictDoNothing({
                        target: [userPosts.userId, userPosts.postId],
                    })
                ;[row] = await locked()
                if (!row) return null
            }
            const current = toUserPost(row)
            const next = record(current)
            const readChanged = next.readState !== current.readState
            const playback = {
                playbackPosition: next.playback?.position ?? null,
                playbackDuration: next.playback?.duration ?? null,
                playbackUpdatedAt: next.playback?.updatedAt ?? null,
            }
            const changes = {
                ...playback,
                ...(readChanged
                    ? { readState: next.readState, readBatch: null }
                    : {}),
            }
            const [saved] = await this.database.current
                .update(userPosts)
                .set(changes)
                .where(
                    and(
                        eq(userPosts.userId, userId),
                        eq(userPosts.postId, postId),
                    ),
                )
                .returning()
            return saved ? this.storedOrDropped(toUserPost(saved)) : null
        })
    }

    async currentTime(): Promise<Date> {
        const result = await this.database.current.execute<{ now: Date }>(
            sql`select now() as now`,
        )
        return new Date(result.rows[0]!.now)
    }

    async find(userId: string, postId: string): Promise<UserPost | null> {
        const [row] = await this.database.current
            .select({
                userPost: joinedUserPostColumns,
                post: { id: posts.id, rssLink: posts.rssLink },
            })
            .from(posts)
            .leftJoin(userPosts, storedRowOf(userId))
            .where(and(eq(posts.id, postId), this.inReadersFeed(userId)))
            .limit(1)
        return row ? stateOf(userId, row.userPost, row.post) : null
    }

    async listByPostIds(
        userId: string,
        postIds: string[],
    ): Promise<UserPost[]> {
        if (postIds.length === 0) return []
        const rows = await this.database.current
            .select()
            .from(userPosts)
            .where(
                and(
                    eq(userPosts.userId, userId),
                    inArray(userPosts.postId, postIds),
                ),
            )
        return rows.map(toUserPost)
    }

    async listByUserAndLink(
        userId: string,
        rssLink: string,
    ): Promise<UserPost[]> {
        const rows = await this.database.current
            .select()
            .from(userPosts)
            .where(
                and(
                    eq(userPosts.userId, userId),
                    eq(userPosts.rssLink, rssLink),
                ),
            )
        return rows.map(toUserPost)
    }

    async unreadByUsersForSource(userIds: string[], rssLink: string) {
        const counts = new Map<string, { total: number; source: number }>()
        for (const ids of batches(userIds)) {
            const rows = await this.database.current
                .select({
                    userId: userPosts.userId,
                    total: sql<number>`(count(*) filter (where ${subscriptions.userId} is not null))::int`,
                    source: sql<number>`(count(*) filter (where ${userPosts.rssLink} = ${rssLink}))::int`,
                })
                .from(userPosts)
                .leftJoin(subscriptions, activeSubscription)
                .where(
                    and(
                        inArray(userPosts.userId, ids),
                        eq(userPosts.readState, "unread"),
                    ),
                )
                .groupBy(userPosts.userId)
            for (const { userId, total, source } of rows)
                counts.set(userId, { total, source })
        }
        return counts
    }

    async countUnreadTotal(userId: string): Promise<number> {
        const rows = await this.database.current
            .select({ count: sql<number>`cast(count(*) as int)` })
            .from(userPosts)
            .innerJoin(subscriptions, activeSubscription)
            .where(
                and(
                    eq(userPosts.userId, userId),
                    eq(userPosts.readState, "unread"),
                ),
            )
        return rows[0]?.count ?? 0
    }

    async countUnreadByLinks(
        userId: string,
        rssLinks: string[],
    ): Promise<Map<string, number>> {
        const counts = new Map<string, number>()
        if (rssLinks.length === 0) return counts

        const rows = await this.database.current
            .select({
                rssLink: userPosts.rssLink,
                unreadCount: sql<number>`cast(count(*) as int)`,
            })
            .from(userPosts)
            .where(
                and(
                    eq(userPosts.userId, userId),
                    eq(userPosts.readState, "unread"),
                    inArray(userPosts.rssLink, rssLinks),
                ),
            )
            .groupBy(userPosts.rssLink)

        for (const row of rows) {
            counts.set(row.rssLink, Number(row.unreadCount))
        }
        return counts
    }

    async addMissing(input: UserPost[]): Promise<UserPost[]> {
        const byKey = new Map<string, UserPost>()
        for (const userPost of input) {
            byKey.set(`${userPost.userId}\0${userPost.postId}`, userPost)
        }
        const rows = [...byKey.values()]
        if (rows.length === 0) return []

        // Seven bound values per UserPost. Keep large crawls below the bind limit.
        const batchSize = 9_000
        const insert = async () => {
            const created: UserPost[] = []
            for (const batch of batches(rows, batchSize)) {
                const inserted = await this.database.current
                    .insert(userPosts)
                    .values(
                        batch.map((row) => ({
                            userId: row.userId,
                            postId: row.postId,
                            rssLink: row.rssLink,
                            readState: row.readState,
                            ...muteColumns(row.mute),
                        })),
                    )
                    .onConflictDoNothing({
                        target: [userPosts.userId, userPosts.postId],
                    })
                    .returning()
                created.push(...inserted.map(toUserPost))
            }
            return created
        }
        return rows.length > batchSize
            ? this.database.transaction(insert)
            : insert()
    }

    async toggle(
        userId: string,
        postId: string,
        field: "read" | "favorite" | "later",
        at = new Date(),
    ): Promise<UserPost | null> {
        const time = sql`${at.toISOString()}::timestamptz`
        // Toggled from the default state, for a Post with nothing stored.
        const fromDefault = {
            read: { readState: "unread" as const },
            favorite: { favoriteAt: time },
            later: { laterAt: time },
        }
        const toggled = {
            read: {
                readState: sql`case when ${userPosts.readState} = 'read' then 'unread' else 'read' end`,
                readBatch: null,
                // A muted Post is read, so this marks it unread.
                ...NOT_MUTED,
            },
            favorite: {
                favoriteAt: sql`case when ${userPosts.favoriteAt} is null then ${time} end`,
            },
            later: {
                laterAt: sql`case when ${userPosts.laterAt} is null then ${time} end`,
            },
        }
        return this.upsert(userId, postId, fromDefault[field], toggled[field])
    }

    /**
     * Writes a Post's state in one statement: a stored row gets `changes`,
     * otherwise the default state with `fromDefault` applied is stored, but
     * only for a Post in the user's feed (null otherwise). A result equal to
     * the default is not kept.
     */
    private async upsert(
        userId: string,
        postId: string,
        fromDefault: {
            readState?: "unread"
            favoriteAt?: SQL
            laterAt?: SQL
        },
        changes: PgUpdateSetSource<typeof userPosts>,
    ): Promise<UserPost | null> {
        const [row] = await this.database.current
            .insert(userPosts)
            .select(this.stateFromDefault(userId, postId, fromDefault))
            .onConflictDoUpdate({
                target: [userPosts.userId, userPosts.postId],
                set: changes,
            })
            .returning()
        return row ? this.storedOrDropped(toUserPost(row)) : null
    }

    /**
     * The row to store for a Post in the user's feed: the default state with
     * `fromDefault` applied. Selects nothing for a Post outside their feed.
     */
    private stateFromDefault(
        userId: string,
        postId: string,
        fromDefault: {
            readState?: "unread"
            favoriteAt?: SQL
            laterAt?: SQL
        },
    ) {
        // The order of projected columns follows the insert table's column order.
        return this.database.current
            .select({
                favoriteAt: sql`${fromDefault.favoriteAt ?? sql`null`}`.as(
                    "favorite_at",
                ),
                laterAt: sql`${fromDefault.laterAt ?? sql`null`}`.as(
                    "later_at",
                ),
                userId: sql`${userId}::text`.as("user_id"),
                postId: posts.id,
                rssLink: posts.rssLink,
                readState: sql`${fromDefault.readState ?? "read"}::text`.as(
                    "read_state",
                ),
                playbackPosition: sql`null`.as("playback_position"),
                playbackDuration: sql`null`.as("playback_duration"),
                playbackUpdatedAt: sql`null`.as("playback_updated_at"),
                readBatch: sql`null`.as("read_batch"),
                mutedAt: sql`null`.as("muted_at"),
                muteReason: sql`null`.as("mute_reason"),
                muteRuleId: sql`null`.as("mute_rule_id"),
            })
            .from(posts)
            .where(and(eq(posts.id, postId), this.inReadersFeed(userId)))
    }

    /** A state written back to the default is not kept (`UserPost.isDefault`). */
    private async storedOrDropped(userPost: UserPost): Promise<UserPost> {
        if (userPost.isDefault)
            await this.database.current
                .delete(userPosts)
                .where(
                    and(
                        eq(userPosts.userId, userPost.userId),
                        eq(userPosts.postId, userPost.postId),
                        isDefaultRow,
                    ),
                )
        return userPost
    }
}
