import { sql } from "drizzle-orm"
import {
    check,
    foreignKey,
    index,
    integer,
    pgTable,
    primaryKey,
    text,
    timestamp,
    unique,
} from "drizzle-orm/pg-core"

export const users = pgTable("users", {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    createdAt: timestamp("created_at", {
        withTimezone: true,
        mode: "date",
    }).notNull(),
})

export const signInCodes = pgTable(
    "sign_in_codes",
    {
        id: text("id").primaryKey(),
        email: text("email").notNull(),
        codeHash: text("code_hash").notNull(),
        expiresAt: timestamp("expires_at", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
        attempts: integer("attempts").notNull(),
        createdAt: timestamp("created_at", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
        usedAt: timestamp("used_at", { withTimezone: true, mode: "date" }),
    },
    (table) => [
        index("sign_in_codes_email_created_at_idx").on(
            table.email,
            table.createdAt,
        ),
    ],
)

export const sessions = pgTable("sessions", {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
        .notNull()
        .references(() => users.id),
    expiresAt: timestamp("expires_at", {
        withTimezone: true,
        mode: "date",
    }).notNull(),
})

export const sources = pgTable(
    "sources",
    {
        refreshState: text("refresh_state"),
        rssLink: text("rss_link").primaryKey(),
        title: text("title"),
        kind: text("kind"),
        imageUrl: text("image_url"),
        lastFetchAt: timestamp("last_fetch_at", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
    },
    (table) => [
        check(
            "sources_kind_check",
            sql`${table.kind} is null or ${table.kind} in ('video', 'podcast', 'posts')`,
        ),
    ],
)

export const posts = pgTable(
    "posts",
    {
        id: text("id").primaryKey(),
        rssLink: text("rss_link")
            .notNull()
            .references(() => sources.rssLink),
        title: text("title").notNull(),
        link: text("link").notNull(),
        pubDate: text("pub_date").notNull(),
        content: text("content").notNull(),
        contentSnippet: text("content_snippet").notNull(),
        summary: text("summary").notNull(),
        imageUrl: text("image_url"),
    },
    (table) => [
        unique("posts_id_rss_link_unique").on(table.id, table.rssLink),
        index("posts_rss_link_idx").on(table.rssLink),
    ],
)

export const subscriptions = pgTable(
    "subscriptions",
    {
        removedAt: timestamp("removed_at", {
            withTimezone: true,
            mode: "date",
        }),
        subscribedAt: timestamp("subscribed_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
        userId: text("user_id")
            .notNull()
            .references(() => users.id),
        rssLink: text("rss_link")
            .notNull()
            .references(() => sources.rssLink),
    },
    (table) => [
        primaryKey({
            name: "subscriptions_pkey",
            columns: [table.userId, table.rssLink],
        }),
        index("subscriptions_rss_link_idx").on(table.rssLink),
    ],
)

export const userPosts = pgTable(
    "user_posts",
    {
        favoriteAt: timestamp("favorite_at", {
            withTimezone: true,
            mode: "date",
        }),
        laterAt: timestamp("later_at", { withTimezone: true, mode: "date" }),
        userId: text("user_id")
            .notNull()
            .references(() => users.id),
        postId: text("post_id").notNull(),
        rssLink: text("rss_link").notNull(),
        readState: text("read_state").notNull(),
    },
    (table) => [
        primaryKey({
            name: "user_posts_pkey",
            columns: [table.userId, table.postId],
        }),
        foreignKey({
            name: "user_posts_post_fk",
            columns: [table.postId, table.rssLink],
            foreignColumns: [posts.id, posts.rssLink],
        }),
        check(
            "user_posts_read_state_check",
            sql`${table.readState} in ('read', 'unread')`,
        ),
        index("user_posts_user_id_rss_link_idx").on(
            table.userId,
            table.rssLink,
        ),
    ],
)
