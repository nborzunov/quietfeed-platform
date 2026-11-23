import { and, eq, isNull, sql } from "drizzle-orm"
import {
    AlreadySubscribed,
    NotSubscribed,
    Subscription,
    type NotifyPreference,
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
        notify: row.notify,
        notifyEmail: row.notifyEmail,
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

    async listNotifyByLink(rssLink: string): Promise<Subscription[]> {
        const rows = await this.database.current
            .select()
            .from(subscriptions)
            .where(
                and(
                    eq(subscriptions.rssLink, rssLink),
                    eq(subscriptions.notify, true),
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

    async saveNotify(
        userId: string,
        rssLink: string,
        preference: NotifyPreference,
    ): Promise<Subscription> {
        const rows = await this.database.current
            .update(subscriptions)
            .set({ notify: preference.notify, notifyEmail: preference.email })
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

    async countNotify(userId: string): Promise<number> {
        const rows = await this.database.current
            .select({ count: sql<number>`cast(count(*) as int)` })
            .from(subscriptions)
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    eq(subscriptions.notify, true),
                    isNull(subscriptions.removedAt),
                ),
            )
        return rows[0]?.count ?? 0
    }

    async disableAllNotify(userId: string): Promise<number> {
        // Removed Subscriptions are included so resubscribing does not bring Notify back.
        const rows = await this.database.current
            .update(subscriptions)
            .set({ notify: false })
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    eq(subscriptions.notify, true),
                ),
            )
            .returning({ removedAt: subscriptions.removedAt })
        return rows.filter((row) => row.removedAt === null).length
    }
}
