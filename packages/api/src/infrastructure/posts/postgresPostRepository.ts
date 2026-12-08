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
import {
    leadImageUrl,
    newestFirst,
    Post,
    type PostSummary,
} from "../../domain/posts/post.js"
import type {
    DiscoveryPeriod,
    PostRepository,
} from "../../domain/posts/postRepository.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { posts, subscriptions } from "../db/schema.js"

export function toPost(row: typeof posts.$inferSelect): Post {
    return new Post({
        id: row.id,
        rssLink: row.rssLink,
        title: row.title,
        link: row.link,
        publishedAt: row.pubDate ?? undefined,
        content: row.content,
        contentSnippet: row.contentSnippet,
        summary: row.summary,
        imageUrl: row.imageUrl ?? undefined,
        discoveredAt: row.discoveredAt ?? undefined,
    })
}

export function toPostSummary(
    row: Pick<
        typeof posts.$inferSelect,
        | "id"
        | "rssLink"
        | "title"
        | "link"
        | "pubDate"
        | "contentSnippet"
        | "imageUrl"
        | "discoveredAt"
    > & { leadImageTag: string | null },
): PostSummary {
    const lead = row.leadImageTag
        ? leadImageUrl(row.leadImageTag, row.link)
        : undefined
    return {
        ...(lead ? { leadImageUrl: lead } : {}),
        id: row.id,
        rssLink: row.rssLink,
        title: row.title,
        link: row.link,
        ...(row.pubDate ? { publishedAt: row.pubDate } : {}),
        contentSnippet: row.contentSnippet,
        ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
        ...(row.discoveredAt ? { discoveredAt: row.discoveredAt } : {}),
    }
}

export class PostgresPostRepository implements PostRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async publicationsByLinks(rssLinks: string[]) {
        if (rssLinks.length === 0) return new Map()
        const rows = await this.database.current
            .select({
                rssLink: posts.rssLink,
                count: sql<number>`cast(count(*) as int)`,
                latestAt: sql<Date | null>`max(${posts.pubDate})`.mapWith(
                    posts.pubDate,
                ),
            })
            .from(posts)
            .where(inArray(posts.rssLink, rssLinks))
            .groupBy(posts.rssLink)
        return new Map(
            rows.map((row) => [
                row.rssLink,
                {
                    count: row.count,
                    ...(row.latestAt ? { latestAt: row.latestAt } : {}),
                },
            ]),
        )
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

    async storedIds(rssLink: string, postIds: string[]): Promise<Set<string>> {
        if (postIds.length === 0) return new Set()
        const rows = await this.database.current
            .select({ id: posts.id })
            .from(posts)
            .where(and(eq(posts.rssLink, rssLink), inArray(posts.id, postIds)))
        return new Set(rows.map((row) => row.id))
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
    ): Promise<Pick<Post, "id" | "rssLink" | "title">[]> {
        return this.database.current
            .select({
                id: posts.id,
                rssLink: posts.rssLink,
                title: posts.title,
            })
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
    }

    async saveAll(input: Post[]): Promise<Post[]> {
        const byId = new Map<string, Post>()
        for (const post of input) {
            byId.set(post.id, post)
        }
        const rows = [...byId.values()]
        if (rows.length === 0) return []

        // A Post stored under another Source moves to this one: new to it.
        const moved = new Set(
            (
                await this.database.current
                    .select({ id: posts.id, rssLink: posts.rssLink })
                    .from(posts)
                    .where(inArray(posts.id, [...byId.keys()]))
            )
                .filter((row) => row.rssLink !== byId.get(row.id)?.rssLink)
                .map((row) => row.id),
        )
        const saved = await this.database.current
            .insert(posts)
            .values(
                rows.map((post) => ({
                    id: post.id,
                    rssLink: post.rssLink,
                    title: post.title,
                    link: post.link,
                    pubDate: post.publishedAt ?? null,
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
            // A row this statement inserted has no deleting transaction yet.
            .returning({ id: posts.id, inserted: sql<boolean>`xmax = 0` })
        return saved.flatMap(({ id, inserted }) => {
            const post = inserted || moved.has(id) ? byId.get(id) : undefined
            return post ? [post] : []
        })
    }
}
