import { eq } from "drizzle-orm"
import { ShortcutSettings } from "../../domain/shortcuts/shortcutSettings.js"
import type { ShortcutSettingsRepository } from "../../domain/shortcuts/shortcutSettingsRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { users } from "../db/schema.js"

/** Shortcuts are a column of `users`; every user has them. */
export class PostgresShortcutSettingsRepository implements ShortcutSettingsRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async find(userId: string): Promise<ShortcutSettings | null> {
        const rows = await this.database.current
            .select({ shortcuts: users.shortcuts })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return new ShortcutSettings({ userId, custom: row.shortcuts })
    }

    async save(settings: ShortcutSettings): Promise<boolean> {
        const custom: Record<string, string> = {}
        for (const [id, binding] of Object.entries(settings.custom))
            if (binding !== undefined) custom[id] = binding
        const rows = await this.database.current
            .update(users)
            .set({ shortcuts: custom })
            .where(eq(users.id, settings.userId))
            .returning({ id: users.id })
        return rows.length > 0
    }
}
