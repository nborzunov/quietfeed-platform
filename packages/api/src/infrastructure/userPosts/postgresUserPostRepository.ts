import {
    and,
    asc,
    desc,
    eq,
    ilike,
    inArray,
    isNotNull,
    isNull,
    lte,
    or,
    sql,
    type SQL,
} from "drizzle-orm"
import type { Page, PageRequest } from "../../domain/pagination.js"
import {
    positionOf,
    postListSort,
    type MarkAllAsRead,
    type PostList,
    type PostListPosition,
} from "../../domain/posts/postList.js"
import {
    UserPost,
    type SavedPlayback,
} from "../../domain/userPosts/userPost.js"
import type {
    CollectionPost,
    ListedPost,
    UserPostRepository,
} from "../../domain/userPosts/userPostRepository.js"
import { batches } from "../db/batches.js"
import { decodeNullablePageCursor, encodePageCursor } from "../db/pageCursor.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { posts, sources, subscriptions, userPosts } from "../db/schema.js"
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
    })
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
        filters.unreadOnly ? eq(userPosts.readState, "unread") : undefined,
        filters.favoritesOnly ? isNotNull(userPosts.favoriteAt) : undefined,
        filters.kind === "posts"
            ? or(isNull(sources.kind), eq(sources.kind, "posts"))
            : filters.kind
              ? eq(sources.kind, filters.kind)
              : undefined,
        filters.rssLink ? eq(userPosts.rssLink, filters.rssLink) : undefined,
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

export class PostgresUserPostRepository implements UserPostRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async listPage(
        list: PostList,
        page: PageRequest,
    ): Promise<Page<ListedPost>> {
        const after = page.cursor
            ? decodeNullablePageCursor(page.cursor)
            : undefined
        const direction =
            postListSort(list.order).direction === "asc" ? asc : desc
        const rows = await this.database.current
            .select({
                userPost: joinedUserPostColumns,
                post: {
                    id: posts.id,
                    rssLink: posts.rssLink,
                    title: posts.title,
                    link: posts.link,
                    pubDate: posts.pubDate,
                    contentSnippet: posts.contentSnippet,
                    imageUrl: posts.imageUrl,
                    discoveredAt: posts.discoveredAt,
                    // The first <img> tag, so rows keep a thumbnail without the content.
                    leadImageTag: sql<
                        string | null
                    >`substring(${posts.content} from '<[iI][mM][gG][^>]*>')`,
                },
                source: sources,
                subscribed: sql<boolean>`${subscriptions.userId} is not null`,
            })
            .from(userPosts)
            .innerJoin(posts, eq(posts.id, userPosts.postId))
            .innerJoin(sources, eq(sources.rssLink, posts.rssLink))
            .leftJoin(subscriptions, activeSubscription)
            .where(and(inPostList(list), after && afterPosition(list, after)))
            .orderBy(direction(sortTime(list)), direction(posts.id))
            .limit(page.limit + 1)
        const items = rows
            .slice(0, page.limit)
            .map(({ userPost, post, source, subscribed }) => ({
                userPost: toUserPost(userPost),
                post: toPostSummary(post),
                source: source ? toSource(source) : null,
                subscribed,
            }))
        const last = items.at(-1)
        return {
            items,
            nextCursor:
                rows.length > page.limit && last
                    ? encodePageCursor(
                          positionOf(list.order, {
                              id: last.post.id,
                              publishedAt: last.post.publishedAt,
                              favoriteAt: last.userPost.favoriteAt,
                              laterAt: last.userPost.laterAt,
                          }),
                      )
                    : null,
        }
    }

    async countList(list: PostList): Promise<number> {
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
            })
            .from(userPosts)
            .innerJoin(posts, eq(posts.id, userPosts.postId))
            .innerJoin(sources, eq(sources.rssLink, posts.rssLink))
            .leftJoin(subscriptions, activeSubscription)
            .where(
                and(eq(userPosts.userId, userId), eq(userPosts.postId, postId)),
            )
            .limit(1)
        if (!row) return null
        return {
            userPost: toUserPost(row.userPost),
            post: toPost(row.post),
            source: row.source ? toSource(row.source) : null,
            subscribed: row.subscribed,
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
        const rows = await this.database.current
            .update(userPosts)
            .set({ readState: "read", readBatch: batchId })
            .where(
                and(
                    eq(userPosts.userId, marking.list.userId),
                    eq(userPosts.readState, "unread"),
                    inArray(userPosts.postId, covered),
                ),
            )
            .returning()
        return rows.map(toUserPost)
    }

    async markUnread(userId: string, batchId: string): Promise<UserPost[]> {
        const rows = await this.database.current
            .update(userPosts)
            .set({ readState: "unread", readBatch: null })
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

    async setRead(
        userId: string,
        postId: string,
        read: boolean,
    ): Promise<UserPost | null> {
        const [row] = await this.database.current
            .update(userPosts)
            .set({ readState: read ? "read" : "unread", readBatch: null })
            .where(
                and(eq(userPosts.userId, userId), eq(userPosts.postId, postId)),
            )
            .returning()
        return row ? toUserPost(row) : null
    }

    async savePlayback(
        userId: string,
        postId: string,
        record: (current: UserPost) => UserPost,
    ): Promise<UserPost | null> {
        return this.database.transaction(async () => {
            const [row] = await this.database.current
                .select()
                .from(userPosts)
                .where(
                    and(
                        eq(userPosts.userId, userId),
                        eq(userPosts.postId, postId),
                    ),
                )
                .for("update")
            if (!row) return null
            const current = toUserPost(row)
            const next = record(current)
            const readChanged = next.readState !== current.readState
            const [saved] = await this.database.current
                .update(userPosts)
                .set({
                    playbackPosition: next.playback?.position ?? null,
                    playbackDuration: next.playback?.duration ?? null,
                    playbackUpdatedAt: next.playback?.updatedAt ?? null,
                    ...(readChanged
                        ? { readState: next.readState, readBatch: null }
                        : {}),
                })
                .where(
                    and(
                        eq(userPosts.userId, userId),
                        eq(userPosts.postId, postId),
                    ),
                )
                .returning()
            return saved ? toUserPost(saved) : null
        })
    }

    async currentTime(): Promise<Date> {
        const result = await this.database.current.execute<{ now: Date }>(
            sql`select now() as now`,
        )
        return new Date(result.rows[0]!.now)
    }

    async find(userId: string, postId: string): Promise<UserPost | null> {
        const rows = await this.database.current
            .select()
            .from(userPosts)
            .where(
                and(eq(userPosts.userId, userId), eq(userPosts.postId, postId)),
            )
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toUserPost(row)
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

        // Four bound values per UserPost. Keep large crawls below the bind limit.
        const batchSize = 10_000
        const insert = async () => {
            const created: UserPost[] = []
            for (const batch of batches(rows, batchSize)) {
                const inserted = await this.database.current
                    .insert(userPosts)
                    .values(
                        batch.map(({ userId, postId, rssLink, readState }) => ({
                            userId,
                            postId,
                            rssLink,
                            readState,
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

    async seedFromSource(
        userId: string,
        rssLink: string,
        readState: UserPost["readState"],
    ): Promise<void> {
        const db = this.database.current
        // The order of projected columns follows the insert table's column order.
        await db
            .insert(userPosts)
            .select(
                db
                    .select({
                        favoriteAt: sql`null`.as("favorite_at"),
                        laterAt: sql`null`.as("later_at"),
                        userId: sql`${userId}::text`.as("user_id"),
                        postId: posts.id,
                        rssLink: posts.rssLink,
                        readState: sql`${readState}::text`.as("read_state"),
                        playbackPosition: sql`null`.as("playback_position"),
                        playbackDuration: sql`null`.as("playback_duration"),
                        playbackUpdatedAt: sql`null`.as("playback_updated_at"),
                        readBatch: sql`null`.as("read_batch"),
                    })
                    .from(posts)
                    .where(eq(posts.rssLink, rssLink)),
            )
            .onConflictDoNothing({
                target: [userPosts.userId, userPosts.postId],
            })
    }

    async toggle(
        userId: string,
        postId: string,
        field: "read" | "favorite" | "later",
        at = new Date(),
    ): Promise<UserPost | null> {
        const values = {
            read: {
                readState: sql`case when ${userPosts.readState} = 'read' then 'unread' else 'read' end`,
                readBatch: null,
            },
            favorite: {
                favoriteAt: sql`case when ${userPosts.favoriteAt} is null then ${at.toISOString()}::timestamptz end`,
            },
            later: {
                laterAt: sql`case when ${userPosts.laterAt} is null then ${at.toISOString()}::timestamptz end`,
            },
        }
        const [row] = await this.database.current
            .update(userPosts)
            .set(values[field])
            .where(
                and(eq(userPosts.userId, userId), eq(userPosts.postId, postId)),
            )
            .returning()
        return row ? toUserPost(row) : null
    }

    async update(
        userPost: UserPost,
        collection?: "favorite" | "later",
    ): Promise<void> {
        const rows = await this.database.current
            .update(userPosts)
            .set(
                collection === "favorite"
                    ? { favoriteAt: userPost.favoriteAt ?? null }
                    : collection === "later"
                      ? { laterAt: userPost.laterAt ?? null }
                      : { readState: userPost.readState },
            )
            .where(
                and(
                    eq(userPosts.userId, userPost.userId),
                    eq(userPosts.postId, userPost.postId),
                ),
            )
            .returning({ userId: userPosts.userId })
        if (rows.length === 0) {
            throw new Error(
                "Cannot update a user post that has not been created",
            )
        }
    }
}
