import { sql } from "drizzle-orm"
import { check, foreignKey, index, pgTable, primaryKey, text, timestamp, unique } from "drizzle-orm/pg-core"

export const sources = pgTable("sources", {
    rssLink: text("rss_link").primaryKey(),
    title: text("title"),
    lastFetchAt: timestamp("last_fetch_at", { withTimezone: true, mode: "date" }).notNull(),
})

export const posts = pgTable("posts", {
    id: text("id").primaryKey(),
    rssLink: text("rss_link").notNull().references(() => sources.rssLink),
    title: text("title").notNull(),
    link: text("link").notNull(),
    pubDate: text("pub_date").notNull(),
    content: text("content").notNull(),
    contentSnippet: text("content_snippet").notNull(),
    summary: text("summary").notNull(),
}, (table) => [
    unique("posts_id_rss_link_unique").on(table.id, table.rssLink),
    index("posts_rss_link_idx").on(table.rssLink),
])

export const subscriptions = pgTable("subscriptions", {
    userId: text("user_id").notNull(),
    rssLink: text("rss_link").notNull().references(() => sources.rssLink),
}, (table) => [
    primaryKey({ name: "subscriptions_pkey", columns: [table.userId, table.rssLink] }),
    index("subscriptions_rss_link_idx").on(table.rssLink),
])

export const userPosts = pgTable("user_posts", {
    userId: text("user_id").notNull(),
    postId: text("post_id").notNull(),
    rssLink: text("rss_link").notNull(),
    readState: text("read_state").notNull(),
}, (table) => [
    primaryKey({ name: "user_posts_pkey", columns: [table.userId, table.postId] }),
    foreignKey({
        name: "user_posts_post_fk",
        columns: [table.postId, table.rssLink],
        foreignColumns: [posts.id, posts.rssLink],
    }),
    check("user_posts_read_state_check", sql`${table.readState} in ('read', 'unread')`),
    index("user_posts_user_id_rss_link_idx").on(table.userId, table.rssLink),
])
