import { asc, eq, inArray, sql } from "drizzle-orm"
import type { AccountDataStore } from "../../application/accounts/accountDeps.js"
import {
    exclusiveSourceLinks,
    type AccountExportSections,
} from "../../domain/accounts/account.js"
import type { User } from "../../domain/users/user.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { sources, subscriptions } from "../db/schema.js"
import {
    type AccountExportScope,
    userDataInventory,
} from "./userDataInventory.js"

export class PostgresAccountDataStore implements AccountDataStore {
    constructor(private readonly database: DatabaseHandle) {}

    async collect(user: User): Promise<AccountExportSections> {
        const db = this.database.current
        const scope = await this.exportScope(user)
        const sections: AccountExportSections = {}
        for (const entry of userDataInventory) {
            if ("excluded" in entry.export) continue
            sections[entry.export.section] = (await entry.export.rows(
                db,
                scope,
            )) as unknown[]
        }
        return sections
    }

    /**
     * Must run inside a transaction. Before deciding which Sources are exclusive it
     * takes, in this order, the same per-Source advisory lock that refresh holds
     * (`DatabaseHandle.withLock`) and a row lock on each Source. A refresh in flight
     * therefore finishes first, and no one can subscribe to a Source until erasure
     * commits; both locks are released at commit.
     */
    async erase(user: User): Promise<void> {
        const db = this.database.current
        const scope = await this.exportScope(user)
        const ordered = [...scope.sourceLinks].sort()
        let related: { userId: string; rssLink: string }[] = []
        if (ordered.length > 0) {
            // Evaluate each lock in the same order as the sorted links.
            await db.execute(sql`
                select pg_advisory_xact_lock(hashtextextended(link, 0))
                from unnest(${sql.param(ordered)}::text[]) with ordinality as batch(link, position)
                order by position
            `)
            await db
                .select({ rssLink: sources.rssLink })
                .from(sources)
                .where(inArray(sources.rssLink, ordered))
                .orderBy(asc(sources.rssLink))
                .for("update")
            related = await db
                .select({
                    userId: subscriptions.userId,
                    rssLink: subscriptions.rssLink,
                })
                .from(subscriptions)
                .where(inArray(subscriptions.rssLink, ordered))
        }
        const eraseScope = {
            ...scope,
            exclusiveSourceLinks: exclusiveSourceLinks(user.id, related),
        }
        for (const entry of [...userDataInventory].reverse()) {
            if (typeof entry.erase !== "function") continue
            await entry.erase(db, eraseScope)
        }
    }

    private async exportScope(user: User): Promise<AccountExportScope> {
        const own = await this.database.current
            .select({ rssLink: subscriptions.rssLink })
            .from(subscriptions)
            .where(eq(subscriptions.userId, user.id))
        return {
            userId: user.id,
            email: user.email,
            sourceLinks: own.map((row) => row.rssLink),
        }
    }
}
