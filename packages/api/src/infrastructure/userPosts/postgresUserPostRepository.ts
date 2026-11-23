import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm"
import { UserPost } from "../../domain/userPosts/userPost.js"
import type { UserPostRepository } from "../../domain/userPosts/userPostRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { subscriptions, userPosts } from "../db/schema.js"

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

    async listCollection(
        userId: string,
        collection: "favorite" | "later",
    ): Promise<UserPost[]> {
        const column =
            collection === "favorite" ? userPosts.favoriteAt : userPosts.laterAt
        const rows = await this.database.current
            .select()
            .from(userPosts)
            .where(and(eq(userPosts.userId, userId), isNotNull(column)))
        return rows.map(toUserPost)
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

        const inserted = await this.database.current
            .insert(userPosts)
            .values(
                rows.map((userPost) => ({
                    userId: userPost.userId,
                    postId: userPost.postId,
                    rssLink: userPost.rssLink,
                    readState: userPost.readState,
                })),
            )
            .onConflictDoNothing({
                target: [userPosts.userId, userPosts.postId],
            })
            .returning()
        return inserted.map(toUserPost)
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
