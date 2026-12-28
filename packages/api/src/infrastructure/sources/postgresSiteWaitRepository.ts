import { and, eq, gt, sql } from "drizzle-orm"
import type { SiteWaitRepository } from "../../domain/sources/siteWaitRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { siteWaits } from "../db/schema.js"

export class PostgresSiteWaitRepository implements SiteWaitRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async hold(site: string, until: Date): Promise<void> {
        await this.database.current
            .insert(siteWaits)
            .values({ site, until })
            .onConflictDoUpdate({
                target: siteWaits.site,
                set: {
                    until: sql`greatest(${siteWaits.until}, excluded.until)`,
                },
            })
    }

    async heldUntil(site: string, now: Date): Promise<Date | undefined> {
        const [row] = await this.database.current
            .select({ until: siteWaits.until })
            .from(siteWaits)
            .where(and(eq(siteWaits.site, site), gt(siteWaits.until, now)))
        return row?.until
    }
}
