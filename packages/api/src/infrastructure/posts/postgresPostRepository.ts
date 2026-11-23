import {
    and,
    asc,
    desc,
    eq,
    gt,
    gte,
    inArray,
    isNull,
    lt,
    or,
    sql,
} from "drizzle-orm"
import { newestFirst, Post } from "../../domain/posts/post.js"
import type {
    DiscoveryPeriod,
    PostRepository,
} from "../../domain/posts/postRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { posts, subscriptions } from "../db/schema.js"

function toPost(row: typeof posts.$inferSelect): Post {
    return new Post({
        id: row.id,
        rssLink: row.rssLink,
        title: row.title,
        link: row.link,
        pubDate: row.pubDate,
        content: row.content,
        contentSnippet: row.contentSnippet,
        summary: row.summary,
        imageUrl: row.imageUrl ?? undefined,
        discoveredAt: row.discoveredAt ?? undefined,
    })
}

export class PostgresPostRepository implements PostRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async latestPublicationByLinks(
        rssLinks: string[],
    ): Promise<Map<string, string>> {
        if (rssLinks.length === 0) return new Map()
        // Legacy publication values may be RFC dates or ISO strings; order through the domain parser.
        const rows = await this.database.current
            .select({
                id: posts.id,
                rssLink: posts.rssLink,
                pubDate: posts.pubDate,
            })
            .from(posts)
            .where(inArray(posts.rssLink, rssLinks))
        const latest = new Map<string, string>()
        for (const row of newestFirst(rows))
            if (!latest.has(row.rssLink)) latest.set(row.rssLink, row.pubDate)
        return latest
    }

    async countByLinks(rssLinks: string[]): Promise<Map<string, number>> {
        const counts = new Map<string, number>()
        if (rssLinks.length === 0) return counts

        const rows = await this.database.current
            .select({
                rssLink: posts.rssLink,
                total: sql<number>`cast(count(*) as int)`,
            })
            .from(posts)
            .where(inArray(posts.rssLink, rssLinks))
            .groupBy(posts.rssLink)

        for (const row of rows) {
            counts.set(row.rssLink, Number(row.total))
        }
        return counts
    }

    async listByLink(rssLink: string): Promise<Post[]> {
        const rows = await this.database.current
            .select()
            .from(posts)
            .where(eq(posts.rssLink, rssLink))
        return newestFirst(rows.map(toPost))
    }

    async listByIds(ids: string[]): Promise<Post[]> {
        if (ids.length === 0) return []

        const rows = await this.database.current
            .select()
            .from(posts)
            .where(inArray(posts.id, ids))
        return rows.map(toPost)
    }

    async listAfter(
        afterId: string | undefined,
        limit: number,
    ): Promise<Post[]> {
        // Both the filter and the order use the column collation, so the cursor stays consistent.
        const rows = await this.database.current
            .select()
            .from(posts)
            .where(afterId === undefined ? undefined : gt(posts.id, afterId))
            .orderBy(asc(posts.id))
            .limit(limit)
        return rows.map(toPost)
    }

    async listDiscoveredWhileSubscribed(
        userId: string,
        period: DiscoveryPeriod,
    ): Promise<Post[]> {
        const rows = await this.database.current
            .select({ post: posts })
            .from(posts)
            .innerJoin(
                subscriptions,
                and(
                    eq(subscriptions.rssLink, posts.rssLink),
                    eq(subscriptions.userId, userId),
                ),
            )
            .where(
                and(
                    gte(posts.discoveredAt, period.start),
                    lt(posts.discoveredAt, period.end),
                    gte(posts.discoveredAt, subscriptions.subscribedAt),
                    or(
                        isNull(subscriptions.removedAt),
                        lt(posts.discoveredAt, subscriptions.removedAt),
                    ),
                ),
            )
            .orderBy(desc(posts.discoveredAt), asc(posts.id))
        return rows.map((row) => toPost(row.post))
    }

    async saveAll(input: Post[]): Promise<void> {
        const byId = new Map<string, Post>()
        for (const post of input) {
            byId.set(post.id, post)
        }
        const rows = [...byId.values()]
        if (rows.length === 0) return

        await this.database.current
            .insert(posts)
            .values(
                rows.map((post) => ({
                    id: post.id,
                    rssLink: post.rssLink,
                    title: post.title,
                    link: post.link,
                    pubDate: post.pubDate,
                    content: post.content,
                    contentSnippet: post.contentSnippet,
                    summary: post.summary,
                    imageUrl: post.imageUrl ?? null,
                })),
            )
            .onConflictDoUpdate({
                target: posts.id,
                set: {
                    rssLink: sql`excluded.rss_link`,
                    title: sql`excluded.title`,
                    link: sql`excluded.link`,
                    pubDate: sql`excluded.pub_date`,
                    content: sql`excluded.content`,
                    contentSnippet: sql`excluded.content_snippet`,
                    summary: sql`excluded.summary`,
                    imageUrl: sql`coalesce(excluded.image_url, ${posts.imageUrl})`,
                },
            })
    }
}
