import type { NotifyChange } from "../../domain/subscriptions/notifyChange.js"
import { MissingUser } from "../../domain/users/user.js"
import { and, count, eq, inArray, isNull, max, sql } from "drizzle-orm"
import {
    AlreadySubscribed,
    NotSubscribed,
    Subscription,
} from "../../domain/subscriptions/subscription.js"
import type { Audience } from "../../domain/sources/audience.js"
import type { SubscriptionRepository } from "../../domain/subscriptions/subscriptionRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import {
    isForeignKeyViolation,
    isUniqueViolation,
} from "../db/postgresError.js"
import {
    joinedSourceColumns,
    toSource,
} from "../sources/postgresSourceRepository.js"
import { pushDevices, sources, subscriptions, users } from "../db/schema.js"

function toSubscription(row: typeof subscriptions.$inferSelect): Subscription {
    return new Subscription({
        subscribedAt: row.subscribedAt,
        removedAt: row.removedAt ?? undefined,
        userId: row.userId,
        rssLink: row.rssLink,
        notify: row.notify,
        notifyEmail: row.notifyEmail,
        hideShorts: row.hideShorts,
        notifyPush: row.notifyPush,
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

    async listByUserWithSources(userId: string) {
        const rows = await this.database.current
            .select({
                subscription: subscriptions,
                source: joinedSourceColumns,
            })
            .from(subscriptions)
            .leftJoin(sources, eq(sources.rssLink, subscriptions.rssLink))
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    isNull(subscriptions.removedAt),
                ),
            )
        return rows.map(({ subscription, source }) => ({
            subscription: toSubscription(subscription),
            source: source ? toSource(source) : null,
        }))
    }

    async listActiveLinks(
        userIds: string[],
    ): Promise<Map<string, Set<string>>> {
        const links = new Map<string, Set<string>>()
        if (userIds.length === 0) return links
        const rows = await this.database.current
            .select({
                userId: subscriptions.userId,
                rssLink: subscriptions.rssLink,
            })
            .from(subscriptions)
            .where(
                and(
                    inArray(subscriptions.userId, userIds),
                    isNull(subscriptions.removedAt),
                ),
            )
        for (const { userId, rssLink } of rows) {
            let userLinks = links.get(userId)
            if (!userLinks) links.set(userId, (userLinks = new Set()))
            userLinks.add(rssLink)
        }
        return links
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

    async subscribedBefore(rssLink: string): Promise<boolean> {
        const rows = await this.database.current
            .select({ one: sql`1` })
            .from(subscriptions)
            .where(eq(subscriptions.rssLink, rssLink))
            .limit(1)
        return rows.length > 0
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

    async audienceOf(rssLink: string): Promise<Audience> {
        const [row] = await this.database.current
            .select({
                subscribers: count(),
                lastActiveAt: max(users.lastActiveAt),
                notified: sql<boolean | null>`bool_or(
                    (${users.emailEnabled} and (
                        (${subscriptions.notify} and ${subscriptions.notifyEmail})
                        or (${users.digestEnabled} and ${users.digestEmail})
                    )) or (${users.pushEnabled} and (
                        (${subscriptions.notify} and ${subscriptions.notifyPush})
                        or (${users.digestEnabled} and ${users.digestPush})
                    ) and exists (
                        select 1 from ${pushDevices}
                        where ${pushDevices.userId} = ${users.id}
                        and ${pushDevices.goneAt} is null
                    ))
                )`,
            })
            .from(subscriptions)
            .innerJoin(users, eq(users.id, subscriptions.userId))
            .where(
                and(
                    eq(subscriptions.rssLink, rssLink),
                    isNull(subscriptions.removedAt),
                ),
            )
        return {
            subscribers: row!.subscribers,
            lastActiveAt: row!.lastActiveAt ?? undefined,
            notified: row!.notified ?? false,
        }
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
                    // NEW_SUBSCRIPTION_PLACE (domain/topics): the end of the root level.
                    position: sql`(select coalesce(max(${subscriptions.position}) + 1, 0) from ${subscriptions} where ${subscriptions.userId} = ${subscription.userId} and ${subscriptions.topicId} is null and ${subscriptions.removedAt} is null)`,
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
            if (
                isForeignKeyViolation(
                    error,
                    "subscriptions_user_id_users_id_fk",
                )
            )
                throw new MissingUser(subscription.userId)
            throw error
        }
    }

    async delete(userId: string, rssLink: string): Promise<Subscription> {
        const rows = await this.database.current
            .update(subscriptions)
            // The database clock, which also stamps when crawls found Posts.
            .set({ removedAt: sql`now()` })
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
        change: NotifyChange,
    ): Promise<Subscription> {
        if (
            change.notify === undefined &&
            change.email === undefined &&
            change.push === undefined
        ) {
            const existing = await this.find(userId, rssLink)
            if (!existing) throw new NotSubscribed()
            return existing
        }
        const rows = await this.database.current
            .update(subscriptions)
            .set({
                notify: change.notify,
                notifyEmail: change.email,
                notifyPush: change.push,
            })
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

    async saveHideShorts(
        userId: string,
        rssLink: string,
        hide: boolean,
    ): Promise<void> {
        const rows = await this.database.current
            .update(subscriptions)
            .set({ hideShorts: hide })
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    eq(subscriptions.rssLink, rssLink),
                    isNull(subscriptions.removedAt),
                ),
            )
            .returning({ rssLink: subscriptions.rssLink })
        if (rows.length === 0) throw new NotSubscribed()
    }

    async hidingShorts(rssLink: string): Promise<Set<string>> {
        const rows = await this.database.current
            .select({ userId: subscriptions.userId })
            .from(subscriptions)
            .where(
                and(
                    eq(subscriptions.rssLink, rssLink),
                    eq(subscriptions.hideShorts, true),
                    isNull(subscriptions.removedAt),
                ),
            )
            .for("share")
        return new Set(rows.map(({ userId }) => userId))
    }

    async disableSourceEmail(userId: string, rssLink: string): Promise<void> {
        // A removed Subscription is included so resubscribing does not bring Email back.
        await this.database.current
            .update(subscriptions)
            .set({ notifyEmail: false })
            .where(
                and(
                    eq(subscriptions.userId, userId),
                    eq(subscriptions.rssLink, rssLink),
                    eq(subscriptions.notifyEmail, true),
                ),
            )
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
