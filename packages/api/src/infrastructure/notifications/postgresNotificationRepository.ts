import {
    and,
    desc,
    eq,
    getTableColumns,
    inArray,
    isNull,
    lt,
    or,
    sql,
} from "drizzle-orm"
import {
    Notification,
    isNotificationType,
    type NotificationTarget,
} from "../../domain/notifications/notification.js"
import type { NotificationRepository } from "../../domain/notifications/notificationRepository.js"
import type { Page, PageRequest } from "../../domain/pagination.js"
import { batches } from "../db/batches.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { decodePageCursor, encodePageCursor } from "../db/pageCursor.js"
import { notifications } from "../db/schema.js"

type Row = typeof notifications.$inferSelect

type BurstPayload = { postIds: string[] }
type DigestPayload = { postCount: number; titles: string[] }

function toTarget(row: Row): NotificationTarget {
    if (!isNotificationType(row.type))
        throw new Error(`Unexpected notification type "${row.type}"`)
    switch (row.type) {
        case "new_post":
            return {
                type: "new_post",
                postId: row.postId!,
                rssLink: row.rssLink!,
            }
        case "new_posts_burst":
            return {
                type: "new_posts_burst",
                rssLink: row.rssLink!,
                postIds: (row.payload as BurstPayload).postIds,
            }
        case "digest": {
            const payload = row.payload as DigestPayload
            return {
                type: "digest",
                digestId: row.digestId!,
                postCount: payload.postCount,
                titles: payload.titles,
            }
        }
    }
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
    switch (target.type) {
        case "new_post":
            return {
                ...base,
                postId: target.postId,
                rssLink: target.rssLink,
                payload: {},
            }
        case "new_posts_burst":
            return {
                ...base,
                rssLink: target.rssLink,
                payload: { postIds: target.postIds } satisfies BurstPayload,
            }
        case "digest":
            return {
                ...base,
                digestId: target.digestId,
                payload: {
                    postCount: target.postCount,
                    titles: target.titles,
                } satisfies DigestPayload,
            }
    }
}

export class PostgresNotificationRepository implements NotificationRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async create(
        notification: Notification,
    ): Promise<{ notification: Notification; created: boolean }> {
        const [record] = await this.createMany([notification])
        return record!
    }

    async createMany(
        input: readonly Notification[],
    ): Promise<{ notification: Notification; created: boolean }[]> {
        const db = this.database.current
        const records = []
        const key = (notification: Notification) =>
            JSON.stringify([notification.userId, notification.dedupeKey])
        for (const batch of batches(input)) {
            const inserted = await db
                .insert(notifications)
                .values(batch.map(toRow))
                .onConflictDoNothing()
                .returning()
            const stored = new Map(
                inserted.map((row) => {
                    const notification = toNotification(row)
                    return [key(notification), { notification, created: true }]
                }),
            )
            const duplicates = batch.filter(
                (notification) => !stored.has(key(notification)),
            )
            if (duplicates.length > 0) {
                const rows = await db
                    .select()
                    .from(notifications)
                    .where(
                        or(
                            ...duplicates.map(({ userId, dedupeKey }) =>
                                and(
                                    eq(notifications.userId, userId),
                                    eq(notifications.dedupeKey, dedupeKey),
                                ),
                            ),
                        ),
                    )
                for (const row of rows) {
                    const notification = toNotification(row)
                    stored.set(key(notification), {
                        notification,
                        created: false,
                    })
                }
            }
            for (const notification of batch) {
                const record = stored.get(key(notification))
                if (!record)
                    throw new Error(
                        "Notification conflicted but no duplicate was found",
                    )
                records.push(record)
                // Repeated keys in the same input report creation only once.
                stored.set(key(notification), { ...record, created: false })
            }
        }
        return records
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

    async countUnreadByUsers(userIds: string[]): Promise<Map<string, number>> {
        const counts = new Map<string, number>()
        for (const ids of batches(userIds)) {
            const rows = await this.database.current
                .select({
                    userId: notifications.userId,
                    count: sql<number>`count(*)::int`,
                })
                .from(notifications)
                .where(
                    and(
                        inArray(notifications.userId, ids),
                        isNull(notifications.readAt),
                    ),
                )
                .groupBy(notifications.userId)
            for (const row of rows) counts.set(row.userId, row.count)
        }
        return counts
    }

    async markRead(
        userId: string,
        notificationId: string,
        at: Date,
    ): Promise<{ notification: Notification; changed: boolean } | null> {
        const db = this.database.current
        const owned = and(
            eq(notifications.userId, userId),
            eq(notifications.id, notificationId),
        )
        const columns = getTableColumns(notifications)
        const marked = db.$with("marked").as(
            db
                .update(notifications)
                .set({ readAt: at })
                .where(and(owned, isNull(notifications.readAt)))
                .returning({
                    id: notifications.id,
                    readAt: notifications.readAt,
                }),
        )
        const [row] = await db
            .with(marked)
            .select({
                ...columns,
                readAt: sql`coalesce(${marked.readAt}, ${notifications.readAt})`.mapWith(
                    notifications.readAt,
                ),
                changed: sql<boolean>`${marked.id} is not null`,
            })
            .from(notifications)
            .leftJoin(marked, eq(marked.id, notifications.id))
            .where(owned)
        if (!row) return null
        if (row.changed || row.readAt)
            return { notification: toNotification(row), changed: row.changed }

        // A concurrent update can win after this statement took its snapshot.
        const current = await this.findById(userId, notificationId)
        return current ? { notification: current, changed: false } : null
    }

    async markPostRead(
        userId: string,
        postId: string,
        at: Date,
    ): Promise<number> {
        const result = await this.database.current
            .update(notifications)
            .set({ readAt: at })
            .where(
                and(
                    eq(notifications.userId, userId),
                    eq(notifications.postId, postId),
                    sql`${notifications.type} = 'new_post'`,
                    isNull(notifications.readAt),
                ),
            )
        return result.rowCount ?? 0
    }

    async markAllRead(userId: string, at: Date): Promise<number> {
        const result = await this.database.current
            .update(notifications)
            .set({ readAt: at })
            .where(
                and(
                    eq(notifications.userId, userId),
                    isNull(notifications.readAt),
                ),
            )
        return result.rowCount ?? 0
    }
}
