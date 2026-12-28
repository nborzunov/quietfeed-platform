import { gt, lt, sql } from "drizzle-orm"
import type {
    PlatformGroup,
    RefreshResultName,
} from "../../domain/sources/platformHealth.js"
import type {
    PlatformHealthRepository,
    RefreshCount,
} from "../../domain/sources/platformHealthRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { platformRefreshes } from "../db/schema.js"

const HOUR_MS = 60 * 60 * 1000

export class PostgresPlatformHealthRepository implements PlatformHealthRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async record(
        platform: PlatformGroup,
        result: RefreshResultName,
        at: Date,
    ): Promise<void> {
        const hour = new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS)
        await this.database.current
            .insert(platformRefreshes)
            .values({ hour, platform, result, refreshes: 1 })
            .onConflictDoUpdate({
                target: [
                    platformRefreshes.hour,
                    platformRefreshes.platform,
                    platformRefreshes.result,
                ],
                set: { refreshes: sql`${platformRefreshes.refreshes} + 1` },
            })
    }

    async countsSince(since: Date): Promise<RefreshCount[]> {
        const rows = await this.database.current
            .select({
                platform: platformRefreshes.platform,
                result: platformRefreshes.result,
                refreshes: sql<number>`sum(${platformRefreshes.refreshes})::int`,
            })
            .from(platformRefreshes)
            .where(gt(platformRefreshes.hour, since))
            .groupBy(platformRefreshes.platform, platformRefreshes.result)
        // Only `record` writes them.
        return rows as RefreshCount[]
    }

    async forgetBefore(before: Date): Promise<void> {
        await this.database.current
            .delete(platformRefreshes)
            .where(lt(platformRefreshes.hour, before))
    }
}
