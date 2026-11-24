import { and, asc, desc, eq, inArray, lt, or, sql } from "drizzle-orm"
import {
    Digest,
    type DigestFrequency,
    type DigestPreview,
    type DigestSummary,
} from "../../domain/digests/digest.js"
import type { DigestRepository } from "../../domain/digests/digestRepository.js"
import type { Page, PageRequest } from "../../domain/pagination.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { decodePageCursor, encodePageCursor } from "../db/pageCursor.js"
import { digestPosts, digests } from "../db/schema.js"

const summaryColumns = {
    id: digests.id,
    userId: digests.userId,
    frequency: digests.frequency,
    periodStart: digests.periodStart,
    periodEnd: digests.periodEnd,
    createdAt: digests.createdAt,
    postCount: sql<number>`(select cast(count(*) as int) from ${digestPosts} where ${digestPosts.digestId} = ${digests.id})`,
}

type SummaryRow = {
    id: string
    userId: string
    frequency: string
    periodStart: Date
    periodEnd: Date
    createdAt: Date
    postCount: number
}

function toSummary(row: SummaryRow): DigestSummary {
    return { ...row, frequency: row.frequency as DigestFrequency }
}

export class PostgresDigestRepository implements DigestRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async create(digest: Digest): Promise<boolean> {
        return this.database.transaction(async () => {
            const inserted = await this.database.current
                .insert(digests)
                .values({
                    id: digest.id,
                    userId: digest.userId,
                    frequency: digest.frequency,
                    periodStart: digest.periodStart,
                    periodEnd: digest.periodEnd,
                    createdAt: digest.createdAt,
                })
                .onConflictDoNothing({
                    target: [digests.userId, digests.periodStart],
                })
                .returning({ id: digests.id })
            if (inserted.length === 0) return false
            await this.database.current.insert(digestPosts).values(
                digest.posts.map((post) => ({
                    digestId: digest.id,
                    postId: post.postId,
                    rssLink: post.rssLink,
                    position: post.position,
                })),
            )
            return true
        })
    }

    async findById(userId: string, digestId: string): Promise<Digest | null> {
        const rows = await this.database.current
            .select()
            .from(digests)
            .where(and(eq(digests.userId, userId), eq(digests.id, digestId)))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        const posts = await this.database.current
            .select()
            .from(digestPosts)
            .where(eq(digestPosts.digestId, digestId))
            .orderBy(asc(digestPosts.position))
        return new Digest({
            ...row,
            frequency: row.frequency as DigestFrequency,
            posts,
        })
    }

    async listPreviews(
        userId: string,
        digestIds: string[],
    ): Promise<DigestPreview[]> {
        if (digestIds.length === 0) return []

        const rows = await this.database.current
            .select({
                id: digests.id,
                frequency: digests.frequency,
                periodStart: digests.periodStart,
                periodEnd: digests.periodEnd,
            })
            .from(digests)
            .where(
                and(eq(digests.userId, userId), inArray(digests.id, digestIds)),
            )
        return rows.map((row) => ({
            ...row,
            frequency: row.frequency as DigestFrequency,
        }))
    }

    async findLatest(userId: string): Promise<DigestSummary | null> {
        const rows = await this.database.current
            .select(summaryColumns)
            .from(digests)
            .where(eq(digests.userId, userId))
            .orderBy(desc(digests.periodStart))
            .limit(1)
        const row = rows[0]
        if (!row) return null
        return toSummary(row)
    }

    async listByUser(
        userId: string,
        page: PageRequest,
    ): Promise<Page<DigestSummary>> {
        const after = page.cursor ? decodePageCursor(page.cursor) : undefined
        const rows = await this.database.current
            .select(summaryColumns)
            .from(digests)
            .where(
                and(
                    eq(digests.userId, userId),
                    after
                        ? or(
                              lt(digests.periodStart, after.at),
                              and(
                                  eq(digests.periodStart, after.at),
                                  lt(digests.id, after.id),
                              ),
                          )
                        : undefined,
                ),
            )
            .orderBy(desc(digests.periodStart), desc(digests.id))
            .limit(page.limit + 1)
        const items = rows.slice(0, page.limit).map(toSummary)
        const last = items.at(-1)
        return {
            items,
            nextCursor:
                rows.length > page.limit && last
                    ? encodePageCursor({ at: last.periodStart, id: last.id })
                    : null,
        }
    }
}
