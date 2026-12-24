import { eq } from "drizzle-orm"
import { SearchSettings } from "../../domain/search/searchSettings.js"
import type { SearchSettingsRepository } from "../../domain/search/searchSettingsRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { users } from "../db/schema.js"

/** Search settings are a column of `users`; every user has them. */
export class PostgresSearchSettingsRepository implements SearchSettingsRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async find(userId: string): Promise<SearchSettings | null> {
        const [row] = await this.database.current
            .select({ text: users.searchText })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1)
        return row ? new SearchSettings({ userId, text: row.text }) : null
    }

    async save(settings: SearchSettings): Promise<boolean> {
        const rows = await this.database.current
            .update(users)
            .set({ searchText: settings.text })
            .where(eq(users.id, settings.userId))
            .returning({ id: users.id })
        return rows.length > 0
    }
}
