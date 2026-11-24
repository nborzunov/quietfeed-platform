import { and, asc, eq, inArray, lt, or, sql } from "drizzle-orm"
import {
    EmailDelivery,
    type EmailDeliveryStatus,
    type EmailDeliveryTarget,
} from "../../domain/notifications/emailDelivery.js"
import type { EmailDeliveryRepository } from "../../domain/notifications/emailDeliveryRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { emailDeliveries } from "../db/schema.js"

type Row = typeof emailDeliveries.$inferSelect

function toTarget(row: Row): EmailDeliveryTarget {
    if (row.notificationId)
        return { kind: "notification", notificationId: row.notificationId }
    if (row.digestId) return { kind: "digest", digestId: row.digestId }
    throw new Error(`Email delivery ${row.id} has no target`)
}

function toDelivery(row: Row): EmailDelivery {
    return new EmailDelivery({
        id: row.id,
        userId: row.userId,
        target: toTarget(row),
        status: row.status as EmailDeliveryStatus,
        attempts: row.attempts,
        lastError: row.lastError ?? undefined,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        sentAt: row.sentAt ?? undefined,
    })
}

function targetColumn(target: EmailDeliveryTarget) {
    if (target.kind === "notification")
        return eq(emailDeliveries.notificationId, target.notificationId)
    return eq(emailDeliveries.digestId, target.digestId)
}

export class PostgresEmailDeliveryRepository implements EmailDeliveryRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async enqueue(
        delivery: EmailDelivery,
    ): Promise<{ delivery: EmailDelivery; created: boolean }> {
        const target = delivery.target
        const inserted = await this.database.current
            .insert(emailDeliveries)
            .values({
                id: delivery.id,
                userId: delivery.userId,
                notificationId:
                    target.kind === "notification"
                        ? target.notificationId
                        : null,
                digestId: target.kind === "digest" ? target.digestId : null,
                status: delivery.status,
                attempts: delivery.attempts,
                lastError: delivery.lastError ?? null,
                createdAt: delivery.createdAt,
                updatedAt: delivery.updatedAt,
                sentAt: delivery.sentAt ?? null,
            })
            .onConflictDoNothing()
            .returning()
        if (inserted[0])
            return { delivery: toDelivery(inserted[0]), created: true }
        const existing = await this.findByTarget(target)
        if (!existing)
            throw new Error("Email delivery conflicted but none was found")
        return { delivery: existing, created: false }
    }

    async findById(id: string): Promise<EmailDelivery | null> {
        const rows = await this.database.current
            .select()
            .from(emailDeliveries)
            .where(eq(emailDeliveries.id, id))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toDelivery(row)
    }

    async findByTarget(
        target: EmailDeliveryTarget,
    ): Promise<EmailDelivery | null> {
        const rows = await this.database.current
            .select()
            .from(emailDeliveries)
            .where(targetColumn(target))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toDelivery(row)
    }

    async transition(from: EmailDelivery, to: EmailDelivery): Promise<boolean> {
        const rows = await this.database.current
            .update(emailDeliveries)
            .set({
                status: to.status,
                attempts: to.attempts,
                lastError: to.lastError ?? null,
                updatedAt: to.updatedAt,
                sentAt: to.sentAt ?? null,
            })
            .where(
                and(
                    eq(emailDeliveries.id, from.id),
                    eq(emailDeliveries.status, from.status),
                    eq(emailDeliveries.attempts, from.attempts),
                    eq(emailDeliveries.updatedAt, from.updatedAt),
                ),
            )
            .returning({ id: emailDeliveries.id })
        return rows.length > 0
    }

    async claim(
        from: EmailDelivery,
        leaseMs: number,
    ): Promise<EmailDelivery | null> {
        const rows = await this.database.current
            .update(emailDeliveries)
            .set({
                status: "sending",
                // Milliseconds, so the next compare-and-set matches the Date it reads.
                updatedAt: sql`date_trunc('milliseconds', now())`,
            })
            .where(
                and(
                    eq(emailDeliveries.id, from.id),
                    eq(emailDeliveries.status, from.status),
                    eq(emailDeliveries.attempts, from.attempts),
                    eq(emailDeliveries.updatedAt, from.updatedAt),
                    inArray(emailDeliveries.status, ["pending", "sending"]),
                    or(
                        eq(emailDeliveries.status, "pending"),
                        sql`${emailDeliveries.updatedAt} <= now() - (${leaseMs} * interval '1 millisecond')`,
                    ),
                ),
            )
            .returning()
        return rows[0] ? toDelivery(rows[0]) : null
    }

    async listStuck(input: {
        olderThan: Date
        limit: number
    }): Promise<EmailDelivery[]> {
        const rows = await this.database.current
            .select()
            .from(emailDeliveries)
            .where(
                and(
                    inArray(emailDeliveries.status, ["pending", "sending"]),
                    lt(emailDeliveries.updatedAt, input.olderThan),
                ),
            )
            .orderBy(asc(emailDeliveries.updatedAt))
            .limit(input.limit)
        return rows.map(toDelivery)
    }
}
