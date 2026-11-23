import { eq } from "drizzle-orm"
import type { DigestFrequency } from "../../domain/digests/digest.js"
import {
    DigestSchedule,
    NotificationSettings,
    type IsoWeekday,
} from "../../domain/notifications/notificationSettings.js"
import type { NotificationSettingsRepository } from "../../domain/notifications/notificationSettingsRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { users } from "../db/schema.js"

const columns = {
    id: users.id,
    timezone: users.timezone,
    emailEnabled: users.emailEnabled,
    digestEnabled: users.digestEnabled,
    digestFrequency: users.digestFrequency,
    digestWeekday: users.digestWeekday,
    digestTime: users.digestTime,
    digestEmail: users.digestEmail,
}

type Row = {
    [K in keyof typeof columns]: (typeof users.$inferSelect)[K]
}

function toSettings(row: Row): NotificationSettings {
    return new NotificationSettings({
        userId: row.id,
        timezone: row.timezone,
        emailEnabled: row.emailEnabled,
        digest: new DigestSchedule({
            enabled: row.digestEnabled,
            frequency: row.digestFrequency as DigestFrequency,
            weekday: row.digestWeekday as IsoWeekday,
            time: row.digestTime,
            email: row.digestEmail,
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

    async save(settings: NotificationSettings): Promise<void> {
        await this.database.current
            .update(users)
            .set({
                timezone: settings.timezone,
                emailEnabled: settings.emailEnabled,
                digestEnabled: settings.digest.enabled,
                digestFrequency: settings.digest.frequency,
                digestWeekday: settings.digest.weekday,
                digestTime: settings.digest.time,
                digestEmail: settings.digest.email,
            })
            .where(eq(users.id, settings.userId))
    }

    async listDigestEnabled(): Promise<NotificationSettings[]> {
        const rows = await this.database.current
            .select(columns)
            .from(users)
            .where(eq(users.digestEnabled, true))
        return rows.map(toSettings)
    }
}
