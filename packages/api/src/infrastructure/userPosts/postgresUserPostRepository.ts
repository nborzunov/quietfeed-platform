import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm"
import { UserPost } from "../../domain/userPosts/userPost.js"
import type {
    CollectionPost,
    FeedPost,
    UserPostRepository,
} from "../../domain/userPosts/userPostRepository.js"
import { batches } from "../db/batches.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { posts, sources, subscriptions, userPosts } from "../db/schema.js"
import { toPost } from "../posts/postgresPostRepository.js"
import { toSource } from "../sources/postgresSourceRepository.js"

function toReadState(value: string): "read" | "unread" {
    if (value === "read" || value === "unread") return value
    throw new Error(`Unexpected read state "${value}"`)
}

function toUserPost(row: typeof userPosts.$inferSelect): UserPost {
    return new UserPost({
        userId: row.userId,
        postId: row.postId,
        rssLink: row.rssLink,
        readState: toReadState(row.readState),
        favoriteAt: row.favoriteAt ?? undefined,
        laterAt: row.laterAt ?? undefined,
    })
}

export class PostgresUserPostRepository implements UserPostRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async listInActiveSubscription(
        userId: string,
        rssLink: string,
    ): Promise<FeedPost[] | null> {
        const rows = await this.database.current
            .select({
                // Drizzle uses the first column to detect a missing left-joined row.
                userPost: {
                    userId: userPosts.userId,
                    postId: userPosts.postId,
                    rssLink: userPosts.rssLink,
                    readState: userPosts.readState,
                    favoriteAt: userPosts.favoriteAt,
                    laterAt: userPosts.laterAt,
                },
                post: posts,
            })
            .from(subscriptions)
            .leftJoin(
                userPosts,
                and(
                    eq(userPosts.userId, subscriptions.userId),
                    eq(userPosts.rssLink, subscriptions.rssLink),
                ),
            )
            .leftJoin(posts, eq(posts.id, userPosts.postId))
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    eq(subscriptions.rssLink, rssLink),
                    isNull(subscriptions.removedAt),
                ),
            )
        if (rows.length === 0) return null
        return rows.flatMap(({ userPost, post }) =>
            userPost && post
                ? [{ userPost: toUserPost(userPost), post: toPost(post) }]
                : [],
        )
    }

    async listCollection(
        userId: string,
        collection: "favorite" | "later",
    ): Promise<CollectionPost[]> {
        const column =
            collection === "favorite" ? userPosts.favoriteAt : userPosts.laterAt
        const rows = await this.database.current
            .select({
                userPost: userPosts,
                post: posts,
                source: sources,
                subscribed: sql<boolean>`${subscriptions.userId} is not null`,
            })
            .from(userPosts)
            .innerJoin(posts, eq(posts.id, userPosts.postId))
            .innerJoin(sources, eq(sources.rssLink, posts.rssLink))
            .leftJoin(
                subscriptions,
                and(
                    eq(subscriptions.userId, userPosts.userId),
                    eq(subscriptions.rssLink, userPosts.rssLink),
                    isNull(subscriptions.removedAt),
                ),
            )
            .where(and(eq(userPosts.userId, userId), isNotNull(column)))
        return rows.map(({ userPost, post, source, subscribed }) => ({
            userPost: toUserPost(userPost),
            post: toPost(post),
            source: toSource(source),
            subscribed,
        }))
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
                .leftJoin(
                    subscriptions,
                    and(
                        eq(subscriptions.userId, userPosts.userId),
                        eq(subscriptions.rssLink, userPosts.rssLink),
                        isNull(subscriptions.removedAt),
                    ),
                )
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
            .innerJoin(
                subscriptions,
                and(
                    eq(subscriptions.userId, userPosts.userId),
                    eq(subscriptions.rssLink, userPosts.rssLink),
                    isNull(subscriptions.removedAt),
                ),
            )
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
