import { and, gt, isNotNull, lt, lte, sql } from "drizzle-orm"
import type {
    PlatformAttempts,
    PlatformGroup,
    RefreshResultName,
} from "../../domain/sources/platformHealth.js"
import type {
    PlatformHealthRepository,
    RefreshCount,
} from "../../domain/sources/platformHealthRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { platformAlerts, platformRefreshes, sources } from "../db/schema.js"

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

    async attemptsSince(since: Date): Promise<PlatformAttempts[]> {
        // A state stored long ago may hold a NUL, which jsonb refuses.
        const state = sql`case when position('\\u0000' in ${sources.refreshState}) = 0 then ${sources.refreshState}::jsonb end`
        const rows = await this.database.current
            .select({
                platform: sources.platform,
                tried: sql<number>`count(*)::int`,
                failed: sql<number>`(count(*) filter (where ${state} ->> 'error' is not null))::int`,
            })
            .from(sources)
            .where(
                and(
                    isNotNull(sources.platform),
                    gt(sources.lastFetchAt, new Date(0)),
                    sql`(${state} ->> 'attemptAt')::numeric > ${since.getTime()}`,
                ),
            )
            .groupBy(sources.platform)
        return rows as PlatformAttempts[]
    }

    async claimAlert(
        platform: PlatformGroup,
        now: Date,
        toldBefore: Date,
    ): Promise<boolean> {
        const claimed = await this.database.current
            .insert(platformAlerts)
            .values({ platform, alertedAt: now })
            .onConflictDoUpdate({
                target: platformAlerts.platform,
                set: { alertedAt: now },
                setWhere: lte(platformAlerts.alertedAt, toldBefore),
            })
            .returning({ platform: platformAlerts.platform })
        return claimed.length > 0
    }
}
