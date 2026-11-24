import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm"
import {
    Notification,
    type NotificationTarget,
} from "../../domain/notifications/notification.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { Page, PageRequest } from "../../domain/pagination.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { decodePageCursor, encodePageCursor } from "../db/pageCursor.js"
import { notifications } from "../db/schema.js"

type Row = typeof notifications.$inferSelect

type BurstPayload = { postIds: string[] }
type DigestPayload = { postCount: number; titles: string[] }

function toTarget(row: Row): NotificationTarget {
    if (row.type === "new_post")
        return { type: "new_post", postId: row.postId!, rssLink: row.rssLink! }
    if (row.type === "new_posts_burst") {
        const payload = row.payload as BurstPayload
        return {
            type: "new_posts_burst",
            rssLink: row.rssLink!,
            postIds: payload.postIds,
        }
    }
    if (row.type === "digest") {
        const payload = row.payload as DigestPayload
        return {
            type: "digest",
            digestId: row.digestId!,
            postCount: payload.postCount,
            titles: payload.titles,
        }
    }
    throw new Error(`Unexpected notification type "${row.type}"`)
}

function toNotification(row: Row): Notification {
    return new Notification({
        id: row.id,
        userId: row.userId,
        target: toTarget(row),
        readAt: row.readAt ?? undefined,
        createdAt: row.createdAt,
    })
}

function toRow(notification: Notification): typeof notifications.$inferInsert {
    const target = notification.target
    const base = {
        id: notification.id,
        userId: notification.userId,
        type: target.type,
        dedupeKey: notification.dedupeKey,
        readAt: notification.readAt ?? null,
        createdAt: notification.createdAt,
    }
    if (target.type === "new_post")
        return {
            ...base,
            postId: target.postId,
            rssLink: target.rssLink,
            payload: {},
        }
    if (target.type === "new_posts_burst")
        return {
            ...base,
            rssLink: target.rssLink,
            payload: { postIds: target.postIds } satisfies BurstPayload,
        }
    return {
        ...base,
        digestId: target.digestId,
        payload: {
            postCount: target.postCount,
            titles: target.titles,
        } satisfies DigestPayload,
    }
}

export class PostgresNotificationRepository implements NotificationRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async create(
        notification: Notification,
    ): Promise<{ notification: Notification; created: boolean }> {
        const inserted = await this.database.current
            .insert(notifications)
            .values(toRow(notification))
            .onConflictDoNothing()
            .returning()
        if (inserted[0])
            return { notification: toNotification(inserted[0]), created: true }
        const existing = await this.database.current
            .select()
            .from(notifications)
            .where(
                and(
                    eq(notifications.userId, notification.userId),
                    eq(notifications.dedupeKey, notification.dedupeKey),
                ),
            )
            .limit(1)
        if (!existing[0])
            throw new Error(
                "Notification conflicted but no duplicate was found",
            )
        return { notification: toNotification(existing[0]), created: false }
    }

    async findById(
        userId: string,
        notificationId: string,
    ): Promise<Notification | null> {
        const rows = await this.database.current
            .select()
            .from(notifications)
            .where(
                and(
                    eq(notifications.userId, userId),
                    eq(notifications.id, notificationId),
                ),
            )
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toNotification(row)
    }

    async listByUser(
        userId: string,
        page: PageRequest,
    ): Promise<Page<Notification>> {
        const after = page.cursor ? decodePageCursor(page.cursor) : undefined
        const rows = await this.database.current
            .select()
            .from(notifications)
            .where(
                and(
                    eq(notifications.userId, userId),
                    after
                        ? or(
                              lt(notifications.createdAt, after.at),
                              and(
                                  eq(notifications.createdAt, after.at),
                                  lt(notifications.id, after.id),
                              ),
                          )
                        : undefined,
                ),
            )
            .orderBy(desc(notifications.createdAt), desc(notifications.id))
            .limit(page.limit + 1)
        const items = rows.slice(0, page.limit).map(toNotification)
        const last = items.at(-1)
        return {
            items,
            nextCursor:
                rows.length > page.limit && last
                    ? encodePageCursor({ at: last.createdAt, id: last.id })
                    : null,
        }
    }

    async countUnread(userId: string): Promise<number> {
        const rows = await this.database.current
            .select({ count: sql<number>`cast(count(*) as int)` })
            .from(notifications)
            .where(
                and(
                    eq(notifications.userId, userId),
                    isNull(notifications.readAt),
                ),
            )
        return rows[0]?.count ?? 0
    }

    async markRead(
        userId: string,
        notificationId: string,
        at: Date,
    ): Promise<Notification | null> {
        await this.database.current
            .update(notifications)
            .set({ readAt: at })
            .where(
                and(
                    eq(notifications.userId, userId),
                    eq(notifications.id, notificationId),
                    isNull(notifications.readAt),
                ),
            )
        return this.findById(userId, notificationId)
    }

    async listUnreadByPost(
        userId: string,
        postId: string,
    ): Promise<Notification[]> {
        const rows = await this.database.current
            .select()
            .from(notifications)
            .where(
                and(
                    eq(notifications.userId, userId),
                    isNull(notifications.readAt),
                    or(
                        eq(notifications.postId, postId),
                        and(
                            eq(notifications.type, "new_posts_burst"),
                            sql`${notifications.payload} -> 'postIds' @> jsonb_build_array(${postId}::text)`,
                        ),
                    ),
                ),
            )
        return rows.map(toNotification)
    }

    async markAllRead(userId: string, at: Date): Promise<number> {
        const rows = await this.database.current
            .update(notifications)
            .set({ readAt: at })
            .where(
                and(
                    eq(notifications.userId, userId),
                    isNull(notifications.readAt),
                ),
            )
            .returning({ id: notifications.id })
        return rows.length
    }
}
