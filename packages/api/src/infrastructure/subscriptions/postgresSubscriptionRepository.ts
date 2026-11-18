import { and, eq } from "drizzle-orm"
import { AlreadySubscribed, NotSubscribed, Subscription } from "../../domain/subscriptions/subscription.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { isUniqueViolation } from "../db/postgresError.js"
import { subscriptions } from "../db/schema.js"

function toSubscription(row: typeof subscriptions.$inferSelect): Subscription {
    return new Subscription({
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
            .where(eq(subscriptions.userId, userId))
        return rows.map(toSubscription)
    }

    async listByLink(rssLink: string): Promise<Subscription[]> {
        const rows = await this.database.current
            .select()
            .from(subscriptions)
            .where(eq(subscriptions.rssLink, rssLink))
        return rows.map(toSubscription)
    }

    async find(userId: string, rssLink: string): Promise<Subscription | null> {
        const rows = await this.database.current
            .select()
            .from(subscriptions)
            .where(and(eq(subscriptions.userId, userId), eq(subscriptions.rssLink, rssLink)))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toSubscription(row)
    }

    async create(subscription: Subscription): Promise<void> {
        try {
            await this.database.current.insert(subscriptions).values({
                userId: subscription.userId,
                rssLink: subscription.rssLink,
            })
        } catch (error) {
            if (isUniqueViolation(error)) throw new AlreadySubscribed()
            throw error
        }
    }

    async delete(userId: string, rssLink: string): Promise<Subscription> {
        const rows = await this.database.current
            .delete(subscriptions)
            .where(and(eq(subscriptions.userId, userId), eq(subscriptions.rssLink, rssLink)))
            .returning()
        const row = rows[0]
        if (!row) throw new NotSubscribed()
        return toSubscription(row)
    }
}
