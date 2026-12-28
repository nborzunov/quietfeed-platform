import { desc, eq, inArray, sql } from "drizzle-orm"
import { batches } from "../db/batches.js"
import type { DigestFrequency } from "../../domain/digests/digest.js"
import {
    DigestSchedule,
    NotificationSettings,
    type IsoWeekday,
} from "../../domain/notifications/notificationSettings.js"
import type {
    NotificationSettingsPatch,
    NotificationSettingsRepository,
} from "../../domain/notifications/notificationSettingsRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { digests, users } from "../db/schema.js"

const columns = {
    id: users.id,
    timezone: users.timezone,
    emailEnabled: users.emailEnabled,
    pushEnabled: users.pushEnabled,
    digestEnabled: users.digestEnabled,
    digestFrequency: users.digestFrequency,
    digestWeekday: users.digestWeekday,
    digestTime: users.digestTime,
    digestEmail: users.digestEmail,
    digestPush: users.digestPush,
}

type Row = {
    [K in keyof typeof columns]: (typeof users.$inferSelect)[K]
}

function toSettings(row: Row): NotificationSettings {
    return new NotificationSettings({
        userId: row.id,
        timezone: row.timezone,
        emailEnabled: row.emailEnabled,
        pushEnabled: row.pushEnabled,
        digest: new DigestSchedule({
            enabled: row.digestEnabled,
            frequency: row.digestFrequency as DigestFrequency,
            weekday: row.digestWeekday as IsoWeekday,
            time: row.digestTime,
            email: row.digestEmail,
            push: row.digestPush,
        }),
    })
}

/** Settings are columns of `users`; every user has them. */
export class PostgresNotificationSettingsRepository implements NotificationSettingsRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async find(userId: string): Promise<NotificationSettings | null> {
        const rows = await this.database.current
            .select(columns)
            .from(users)
            .where(eq(users.id, userId))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toSettings(row)
    }

    async listByUserIds(userIds: string[]): Promise<NotificationSettings[]> {
        const settings = []
        for (const ids of batches(userIds)) {
            const rows = await this.database.current
                .select(columns)
                .from(users)
                .where(inArray(users.id, ids))
            settings.push(...rows.map(toSettings))
        }
        return settings
    }

    async patch(
        userId: string,
        patch: NotificationSettingsPatch,
    ): Promise<NotificationSettings | null> {
        const values = {
            timezone: patch.timezone,
            emailEnabled: patch.emailEnabled,
            pushEnabled: patch.pushEnabled,
            digestEnabled: patch.digest?.enabled,
            digestFrequency: patch.digest?.frequency,
            digestWeekday: patch.digest?.weekday,
            digestTime: patch.digest?.time,
            digestEmail: patch.digest?.email,
            digestPush: patch.digest?.push,
        }
        if (Object.values(values).every((value) => value === undefined))
            return this.find(userId)

        const [row] = await this.database.current
            .update(users)
            .set(values)
            .where(eq(users.id, userId))
            .returning(columns)
        return row ? toSettings(row) : null
    }

    async save(settings: NotificationSettings): Promise<void> {
        await this.database.current
            .update(users)
            .set({
                timezone: settings.timezone,
                emailEnabled: settings.emailEnabled,
                pushEnabled: settings.pushEnabled,
                digestEnabled: settings.digest.enabled,
                digestFrequency: settings.digest.frequency,
                digestWeekday: settings.digest.weekday,
                digestTime: settings.digest.time,
                digestEmail: settings.digest.email,
                digestPush: settings.digest.push,
            })
            .where(eq(users.id, settings.userId))
    }

    async listDigestCandidates() {
        const db = this.database.current
        const latest = db
            .select({ periodEnd: digests.periodEnd })
            .from(digests)
            .where(eq(digests.userId, users.id))
            .orderBy(desc(digests.periodStart))
            .limit(1)
            .as("latest_digest")
        const rows = await db
            .select({
                ...columns,
                latestPeriodEnd: sql<Date | null>`${latest.periodEnd}`.mapWith(
                    (value: string): Date => new Date(value),
                ),
            })
            .from(users)
            .leftJoinLateral(latest, sql`true`)
            .where(eq(users.digestEnabled, true))
        return rows.map(({ latestPeriodEnd, ...row }) => ({
            settings: toSettings(row),
            latestPeriodEnd,
        }))
    }
}
