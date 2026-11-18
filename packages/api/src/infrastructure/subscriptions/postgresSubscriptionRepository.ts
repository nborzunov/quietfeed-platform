import { and, eq, isNull, sql } from "drizzle-orm"
import {
    AlreadySubscribed,
    NotSubscribed,
    Subscription,
} from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { isUniqueViolation } from "../db/postgresError.js"
import { subscriptions } from "../db/schema.js"

function toSubscription(row: typeof subscriptions.$inferSelect): Subscription {
    return new Subscription({
        subscribedAt: row.subscribedAt,
        removedAt: row.removedAt ?? undefined,
        userId: row.userId,
        rssLink: row.rssLink,
    })
}

export class PostgresSubscriptionRepository implements SubscriptionRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async listByUser(userId: string): Promise<Subscription[]> {
        const rows = await this.database.current
            .select()
            .from(subscriptions)
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    isNull(subscriptions.removedAt),
                ),
            )
        return rows.map(toSubscription)
    }

    async listByLink(rssLink: string): Promise<Subscription[]> {
        const rows = await this.database.current
            .select()
            .from(subscriptions)
            .where(
                and(
                    eq(subscriptions.rssLink, rssLink),
                    isNull(subscriptions.removedAt),
                ),
            )
        return rows.map(toSubscription)
    }

    async find(userId: string, rssLink: string): Promise<Subscription | null> {
        const rows = await this.database.current
            .select()
            .from(subscriptions)
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    eq(subscriptions.rssLink, rssLink),
                    isNull(subscriptions.removedAt),
                ),
            )
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toSubscription(row)
    }

    async create(subscription: Subscription): Promise<void> {
        try {
            await this.database.current
                .insert(subscriptions)
                .values({
                    subscribedAt: subscription.subscribedAt,
                    userId: subscription.userId,
                    rssLink: subscription.rssLink,
                })
                .onConflictDoUpdate({
                    target: [subscriptions.userId, subscriptions.rssLink],
                    set: {
                        removedAt: null,
                        subscribedAt: subscription.subscribedAt,
                    },
                    setWhere: sql`${subscriptions.removedAt} is not null`,
                })
                .returning()
                .then((rows) => {
                    if (rows.length === 0) throw new AlreadySubscribed()
                })
        } catch (error) {
            if (isUniqueViolation(error)) throw new AlreadySubscribed()
            throw error
        }
    }

    async delete(userId: string, rssLink: string): Promise<Subscription> {
        const existing = await this.find(userId, rssLink)
        if (!existing) throw new NotSubscribed()
        const removed = existing.remove()
        const rows = await this.database.current
            .update(subscriptions)
            .set({ removedAt: removed.removedAt })
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    eq(subscriptions.rssLink, rssLink),
                    isNull(subscriptions.removedAt),
                ),
            )
            .returning()
        const row = rows[0]
        if (!row) throw new NotSubscribed()
        return toSubscription(row)
    }
}
