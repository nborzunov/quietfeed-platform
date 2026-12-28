import { asc, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm"
import type {
    SearchBacklog,
    SearchChange,
    SearchChangeRepository,
} from "../../application/search/searchChangeRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { searchIndexChanges } from "../db/schema.js"

export class PostgresSearchChangeRepository implements SearchChangeRepository {
    constructor(private readonly database: DatabaseHandle) {}

    waiting(limit: number): Promise<SearchChange[]> {
        return (
            this.database.current
                .select({
                    postId: searchIndexChanges.postId,
                    revision: searchIndexChanges.revision,
                })
                .from(searchIndexChanges)
                .where(isNull(searchIndexChanges.rejectedAt))
                // Revisions only grow, so they order the changes by age.
                .orderBy(asc(searchIndexChanges.revision))
                .limit(limit)
        )
    }

    async forget(changes: SearchChange[]): Promise<void> {
        if (changes.length === 0) return
        await this.database.current
            .delete(searchIndexChanges)
            .where(this.unlocked(unchangedSince(changes)))
    }

    async reject(changes: SearchChange[]): Promise<void> {
        if (changes.length === 0) return
        await this.database.current
            .update(searchIndexChanges)
            .set({ rejectedAt: sql`now()` })
            .where(this.unlocked(unchangedSince(changes)))
    }

    async retryRejected(): Promise<void> {
        await this.database.current
            .update(searchIndexChanges)
            .set({ rejectedAt: null })
            .where(this.unlocked(isNotNull(searchIndexChanges.rejectedAt)))
    }

    async backlog(): Promise<SearchBacklog> {
        const isWaiting = isNull(searchIndexChanges.rejectedAt)
        const [row] = await this.database.current
            .select({
                waiting: sql<number>`(count(*) filter (where ${isWaiting}))::int`,
                rejected: sql<number>`(count(*) filter (where not ${isWaiting}))::int`,
                oldestSeconds: sql<number>`coalesce(extract(epoch from now() - min(${searchIndexChanges.changedAt}) filter (where ${isWaiting})), 0)::float8`,
            })
            .from(searchIndexChanges)
        return row!
    }

    /**
     * The matching rows no transaction is writing. One that is writing a Post
     * gives its change a new revision anyway, and waiting for it while holding
     * other rows could deadlock with a crawl.
     */
    private unlocked(rows: SQL): SQL {
        return inArray(
            searchIndexChanges.postId,
            this.database.current
                .select({ postId: searchIndexChanges.postId })
                .from(searchIndexChanges)
                .where(rows)
                .for("update", { skipLocked: true }),
        )
    }
}

/** The rows of these changes, except Posts that changed again since. */
function unchangedSince(changes: SearchChange[]): SQL {
    const ids = sql.param(changes.map(({ postId }) => postId))
    const revisions = sql.param(changes.map(({ revision }) => revision))
    return sql`(${searchIndexChanges.postId}, ${searchIndexChanges.revision}) in (select * from unnest(${ids}::text[], ${revisions}::bigint[]))`
}
