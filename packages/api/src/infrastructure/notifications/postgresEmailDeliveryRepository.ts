import { and, asc, eq, inArray, lt } from "drizzle-orm"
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

    async save(delivery: EmailDelivery): Promise<void> {
        await this.database.current
            .update(emailDeliveries)
            .set({
                status: delivery.status,
                attempts: delivery.attempts,
                lastError: delivery.lastError ?? null,
                updatedAt: delivery.updatedAt,
                sentAt: delivery.sentAt ?? null,
            })
            .where(eq(emailDeliveries.id, delivery.id))
    }

    async claim(sending: EmailDelivery): Promise<boolean> {
        const claimed = await this.database.current
            .update(emailDeliveries)
            .set({
                status: sending.status,
                attempts: sending.attempts,
                lastError: sending.lastError ?? null,
                updatedAt: sending.updatedAt,
            })
            .where(
                and(
                    eq(emailDeliveries.id, sending.id),
                    eq(emailDeliveries.status, "pending"),
                ),
            )
            .returning({ id: emailDeliveries.id })
        return claimed.length > 0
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
