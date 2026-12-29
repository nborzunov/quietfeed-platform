import type { ArticleState } from "../../domain/posts/fullArticle.js"
import { sql } from "drizzle-orm"
import {
    bigint,
    boolean,
    check,
    foreignKey,
    index,
    integer,
    jsonb,
    pgSequence,
    pgTable,
    primaryKey,
    smallint,
    text,
    timestamp,
    unique,
    uniqueIndex,
} from "drizzle-orm/pg-core"

/** Foreign keys to a Topic that may be deleted. */
const SET_NULL = "set null"

export const users = pgTable(
    "users",
    {
        id: text("id").primaryKey(),
        email: text("email").notNull().unique(),
        createdAt: timestamp("created_at", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
        /** When the account last opened the app, to the hour: its Sources are checked less after a month away. */
        lastActiveAt: timestamp("last_active_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
        /** IANA time zone; null until the browser detects it or the user picks one. */
        timezone: text("timezone"),
        /** Global Email channel. Masks per-item email choices without changing them. */
        emailEnabled: boolean("email_enabled").notNull().default(true),
        /** Global Push channel. Masks per-item push choices without changing them. */
        pushEnabled: boolean("push_enabled").notNull().default(false),
        digestEnabled: boolean("digest_enabled").notNull().default(false),
        digestFrequency: text("digest_frequency").notNull().default("daily"),
        /** ISO weekday for weekly Digests: 1 = Monday … 7 = Sunday. */
        digestWeekday: smallint("digest_weekday").notNull().default(5),
        /** Local delivery time, `HH:MM` in the user's time zone. */
        digestTime: text("digest_time").notNull().default("12:00"),
        digestEmail: boolean("digest_email").notNull().default(false),
        digestPush: boolean("digest_push").notNull().default(false),
        /**
         * Keyboard shortcut overrides: a JSON object mapping an action id to its
         * key binding (for example `{"post.next": "j", "nav.newPosts": "g n"}`).
         * Actions not listed keep their default key.
         */
        shortcuts: jsonb("shortcuts")
            .$type<Record<string, string>>()
            .notNull()
            .default({}),
        /** Global search also looks in the text of Posts, not only their titles. */
        searchText: boolean("search_text").notNull().default(true),
    },
    (table) => [
        check(
            "users_digest_frequency_check",
            sql`${table.digestFrequency} in ('daily', 'weekly')`,
        ),
        check(
            "users_digest_weekday_check",
            sql`${table.digestWeekday} between 1 and 7`,
        ),
        check(
            "users_digest_time_check",
            sql`${table.digestTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
        ),
        check(
            "users_shortcuts_check",
            sql`jsonb_typeof(${table.shortcuts}) = 'object'`,
        ),
    ],
)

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
        /**
         * What requests are limited to (`siteOf`). Null, and `dueAt` its
         * default, only when the version before this column stored the Source;
         * its next check fills them in.
         */
        site: text("site"),
        /** `platformGroupOf`; null like `site`. */
        platform: text("platform"),
        /** `RefreshPolicy.nextCheckAt`; null once unreachable. */
        dueAt: timestamp("due_at", {
            withTimezone: true,
            mode: "date",
        }).defaultNow(),
        /** Goes ahead of the others when checks are behind. */
        popular: boolean("popular").notNull().default(false),
    },
    (table) => [
        index("sources_due_at_idx").on(table.dueAt),
        check(
            "sources_kind_check",
            sql`${table.kind} is null or ${table.kind} in ('video', 'podcast', 'posts')`,
        ),
    ],
)

/** Sites that asked us to wait: their Sources are left alone until then. */
export const siteWaits = pgTable("site_waits", {
    site: text("site").primaryKey(),
    until: timestamp("until", { withTimezone: true, mode: "date" }).notNull(),
})

/**
 * What we agreed with YouTube's hub for each channel (`NoticeLease`). It names
 * no Source by a foreign key: a lease outlives an erased Source until the hub
 * was told to stop.
 */
export const noticeLeases = pgTable(
    "notice_leases",
    {
        rssLink: text("rss_link").primaryKey(),
        address: text("address").notNull().unique(),
        secret: text("secret").notNull(),
        /** When to ask the hub next: to start, renew or end the lease. */
        askAt: timestamp("ask_at", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
        askedAt: timestamp("asked_at", { withTimezone: true, mode: "date" }),
        leaseUntil: timestamp("lease_until", {
            withTimezone: true,
            mode: "date",
        }),
        noticedAt: timestamp("noticed_at", {
            withTimezone: true,
            mode: "date",
        }),
        ending: boolean("ending").notNull().default(false),
    },
    (table) => [index("notice_leases_ask_at_idx").on(table.askAt)],
)

/** How many refreshes of each platform ended how, by the hour (`platformHealth.ts`). */
export const platformRefreshes = pgTable(
    "platform_refreshes",
    {
        hour: timestamp("hour", { withTimezone: true, mode: "date" }).notNull(),
        platform: text("platform").notNull(),
        result: text("result").notNull(),
        refreshes: integer("refreshes").notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.hour, table.platform, table.result] }),
    ],
)

/** When the operator was last told that most refreshes of a platform fail. */
export const platformAlerts = pgTable("platform_alerts", {
    platform: text("platform").primaryKey(),
    alertedAt: timestamp("alerted_at", {
        withTimezone: true,
        mode: "date",
    }).notNull(),
})

/**
 * The one-time load of a Source's older Posts (`SourceHistory`): its progress
 * commits with each page, so a restart resumes from `cursor`.
 */
export const sourceHistories = pgTable(
    "source_histories",
    {
        rssLink: text("rss_link")
            .primaryKey()
            .references(() => sources.rssLink, { onDelete: "cascade" }),
        state: text("state").notNull(),
        /** The reader's opaque position after the last stored page. */
        cursor: text("cursor"),
        pages: integer("pages").notNull().default(0),
        loaded: integer("loaded").notNull().default(0),
        /** Failures in a row; the last one allowed makes the load unreachable. */
        failures: integer("failures").notNull().default(0),
        startedAt: timestamp("started_at", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
        updatedAt: timestamp("updated_at", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
        error: text("error"),
        /** The page the next ones are compared with (`PageCheckpoint`): its fingerprint. */
        checkpoint: text("checkpoint"),
        /** Pages with Posts read since the load began or last failed. */
        checkpointPages: integer("checkpoint_pages"),
    },
    (table) => [
        check(
            "source_histories_state_check",
            sql`${table.state} in ('loading', 'complete', 'failed', 'unreachable')`,
        ),
        check(
            "source_histories_counts_check",
            sql`${table.pages} >= 0 and ${table.loaded} >= 0 and ${table.failures} >= 0`,
        ),
        check(
            "source_histories_checkpoint_check",
            sql`(${table.checkpoint} is null) = (${table.checkpointPages} is null)`,
        ),
        // The reconciler's sweep of loads still in progress.
        index("source_histories_loading_idx")
            .on(table.updatedAt)
            .where(sql`${table.state} = 'loading'`),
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
        /** When the Source says the Post was published; null when it gives no readable date. */
        pubDate: timestamp("pub_date", { withTimezone: true, mode: "date" }),
        content: text("content").notNull(),
        contentSnippet: text("content_snippet").notNull(),
        summary: text("summary").notNull(),
        imageUrl: text("image_url"),
        /** When a crawl first stored the Post; null for Posts stored before tracking began. */
        discoveredAt: timestamp("discovered_at", {
            withTimezone: true,
            mode: "date",
        }).defaultNow(),
        /** A YouTube video in the Shorts format; null while nobody could tell. */
        isShort: boolean("is_short"),
        /** The audio file of a podcast episode, or of an article read aloud. */
        audioUrl: text("audio_url"),
        /** How long the Post takes, in seconds; null while unknown. */
        lengthSeconds: integer("length_seconds"),
        /** Where loading the full article stands (`ArticleState`); null before anyone asked. */
        articleState: text("article_state").$type<ArticleState>(),
        articleTries: integer("article_tries").notNull().default(0),
        articleTriedAt: timestamp("article_tried_at", {
            withTimezone: true,
            mode: "date",
        }),
    },
    (table) => [
        unique("posts_id_rss_link_unique").on(table.id, table.rssLink),
        index("posts_rss_link_idx").on(table.rssLink),
        index("posts_rss_link_discovered_at_idx").on(
            table.rssLink,
            table.discoveredAt,
        ),
        // Post list pages: (publication time, id) keyset within one Source.
        index("posts_rss_link_published_idx").on(
            table.rssLink,
            sql`coalesce(${table.pubDate}, '-infinity'::timestamptz)`,
            table.id,
        ),
    ],
)

/** Starts above 1, the version a rebuild's `create` gives a search copy. */
export const searchIndexRevision = pgSequence("search_index_revision", {
    startWith: 1000,
})

/**
 * Posts whose search copy may be out of date. Triggers on `posts` (migration
 * 0017) write the rows in the same transaction as the Post; `search.sync`
 * removes them once Elasticsearch has the change.
 */
export const searchIndexChanges = pgTable("search_index_changes", {
    /** No foreign key: the Post may be erased. */
    postId: text("post_id").primaryKey(),
    revision: bigint("revision", { mode: "number" })
        .notNull()
        .default(sql`nextval('search_index_revision')`),
    changedAt: timestamp("changed_at", { withTimezone: true, mode: "date" })
        .notNull()
        .defaultNow(),
    /** Elasticsearch refused this revision's content; an edit or a rebuild tries again. */
    rejectedAt: timestamp("rejected_at", { withTimezone: true, mode: "date" }),
})

/** A user's own folder of Subscriptions; Topics nest through `parent_id`. */
export const topics = pgTable(
    "topics",
    {
        id: text("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => users.id),
        /** Null for a Topic at the root. */
        parentId: text("parent_id"),
        name: text("name").notNull(),
        /** Order among its siblings in the organized list. */
        position: integer("position").notNull().default(0),
        createdAt: timestamp("created_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        unique("topics_id_user_id_unique").on(table.id, table.userId),
        // A parent Topic belongs to the same user.
        foreignKey({
            name: "topics_parent_fk",
            columns: [table.parentId, table.userId],
            foreignColumns: [table.id, table.userId],
        }),
        index("topics_user_id_parent_id_idx").on(table.userId, table.parentId),
        check("topics_parent_check", sql`${table.parentId} <> ${table.id}`),
        check(
            "topics_name_check",
            sql`char_length(btrim(${table.name})) between 1 and 200`,
        ),
        check("topics_position_check", sql`${table.position} >= 0`),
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
        /** Notify (bell): kept across unsubscribe and resubscribe. */
        notify: boolean("notify").notNull().default(false),
        /** Email choice for Notify; persisted even while the global Email channel masks it. */
        notifyEmail: boolean("notify_email").notNull().default(false),
        /** Mutes this Source's Shorts for the reader. */
        hideShorts: boolean("hide_shorts").notNull().default(false),
        /** Push choice for Notify; persisted even while the global Push channel masks it. */
        notifyPush: boolean("notify_push").notNull().default(false),
        /** The Topic that holds this Subscription; null at the root. */
        topicId: text("topic_id"),
        /** Order among its siblings in the organized list. */
        position: integer("position").notNull().default(0),
    },
    (table) => [
        // The Topic belongs to the Subscription's user.
        foreignKey({
            name: "subscriptions_topic_fk",
            columns: [table.topicId, table.userId],
            foreignColumns: [topics.id, topics.userId],
        }),
        index("subscriptions_user_id_topic_id_idx").on(
            table.userId,
            table.topicId,
        ),
        check("subscriptions_position_check", sql`${table.position} >= 0`),
        index("subscriptions_rss_link_notify_idx")
            .on(table.rssLink)
            .where(sql`${table.notify} and ${table.removedAt} is null`),
        primaryKey({
            name: "subscriptions_pkey",
            columns: [table.userId, table.rssLink],
        }),
        index("subscriptions_rss_link_idx").on(table.rssLink),
    ],
)

/** Mute rules: words and phrases that mute a reader's matching new Posts. */
export const muteRules = pgTable(
    "mute_rules",
    {
        id: text("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => users.id),
        phrase: text("phrase").notNull(),
        field: text("field").notNull(),
        scope: text("scope").notNull(),
        /** For the scope `topic`; null once the Topic is deleted. */
        topicId: text("topic_id").references(() => topics.id, {
            onDelete: SET_NULL,
        }),
        /** For the scope `subscription`, which may have ended since. */
        rssLink: text("rss_link").references(() => sources.rssLink),
        /** Null for a rule that lasts forever. */
        expiresAt: timestamp("expires_at", {
            withTimezone: true,
            mode: "date",
        }),
        createdAt: timestamp("created_at", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
    },
    (table) => [
        index("mute_rules_user_id_idx").on(table.userId),
        index("mute_rules_topic_id_idx").on(table.topicId),
        index("mute_rules_rss_link_idx").on(table.rssLink),
        check(
            "mute_rules_field_check",
            sql`${table.field} in ('title', 'titleAndText')`,
        ),
        check(
            "mute_rules_scope_check",
            sql`${table.scope} in ('all', 'topic', 'subscription')
            and (${table.scope} = 'subscription') = (${table.rssLink} is not null)
            and (${table.scope} = 'topic' or ${table.topicId} is null)`,
        ),
    ],
)

/**
 * A reader's state for a Post, stored only when it differs from the default
 * (read, in no collection, no playback); no row means the default.
 */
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
        /** Saved playback position of a video or podcast, in seconds. */
        playbackPosition: integer("playback_position"),
        /** Media length reported by the player, in seconds. */
        playbackDuration: integer("playback_duration"),
        playbackUpdatedAt: timestamp("playback_updated_at", {
            withTimezone: true,
            mode: "date",
        }),
        /** The Mark all as read that made this Post read, so its Undo can find it; cleared by any other read change. */
        readBatch: text("read_batch"),
        /** Muted for this reader since then; muted implies read. */
        mutedAt: timestamp("muted_at", { withTimezone: true, mode: "date" }),
        /** `rule` or `short` (Hide Shorts). */
        muteReason: text("mute_reason"),
        muteRuleId: text("mute_rule_id").references(() => muteRules.id),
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
        // New posts: the user's unread Posts.
        index("user_posts_user_id_unread_idx")
            .on(table.userId, table.rssLink)
            .where(sql`${table.readState} = 'unread'`),
        index("user_posts_user_id_favorite_at_idx")
            .on(table.userId, table.favoriteAt)
            .where(sql`${table.favoriteAt} is not null`),
        index("user_posts_user_id_later_at_idx")
            .on(table.userId, table.laterAt)
            .where(sql`${table.laterAt} is not null`),
        // Rows a list hides, and what Hide Shorts gives back.
        index("user_posts_user_id_muted_idx")
            .on(table.userId, table.rssLink, table.postId)
            .where(sql`${table.mutedAt} is not null`),
        // What a Mute rule muted: its count, and deleting it.
        index("user_posts_mute_rule_id_idx")
            .on(table.muteRuleId)
            .where(sql`${table.muteRuleId} is not null`),
        check(
            "user_posts_mute_check",
            sql`(${table.mutedAt} is null) = (${table.muteReason} is null)
            and (${table.mutedAt} is null or ${table.readState} = 'read')
            and (${table.muteReason} is null or ${table.muteReason} in ('rule', 'short'))
            and (${table.muteReason} is not distinct from 'rule') = (${table.muteRuleId} is not null)`,
        ),
        // A position and the time it was saved come together; a duration only with a position.
        check(
            "user_posts_playback_check",
            sql`(${table.playbackPosition} is null or ${table.playbackPosition} >= 0)
            and (${table.playbackDuration} is null or ${table.playbackDuration} > 0)
            and (${table.playbackPosition} is null) = (${table.playbackUpdatedAt} is null)
            and (${table.playbackDuration} is null or ${table.playbackPosition} is not null)`,
        ),
    ],
)

/** A reader's latest import; the next one takes its place. */
export const importRuns = pgTable("import_runs", {
    id: text("id").primaryKey(),
    userId: text("user_id")
        .notNull()
        .unique()
        .references(() => users.id),
    /** Raised by each retry of the failed feeds. */
    round: integer("round").notNull().default(0),
    startedAt: timestamp("started_at", {
        withTimezone: true,
        mode: "date",
    }).notNull(),
    /** Null while feeds wait for their turn. */
    finishedAt: timestamp("finished_at", {
        withTimezone: true,
        mode: "date",
    }),
})

/** The feeds of an import run, in file order. */
export const importEntries = pgTable(
    "import_entries",
    {
        runId: text("run_id")
            .notNull()
            .references(() => importRuns.id, { onDelete: "cascade" }),
        position: integer("position").notNull(),
        link: text("link").notNull(),
        title: text("title"),
        /** Null for the root, also once the Topic is deleted. */
        topicId: text("topic_id").references(() => topics.id, {
            onDelete: SET_NULL,
        }),
        /** Null until the feed's turn came. */
        outcome: text("outcome"),
        /** Why it failed, as an API error code. */
        error: text("error"),
    },
    (table) => [
        primaryKey({ columns: [table.runId, table.position] }),
        index("import_entries_topic_id_idx").on(table.topicId),
        check(
            "import_entries_outcome_check",
            sql`${table.outcome} in ('subscribed', 'alreadySubscribed', 'failed')`,
        ),
        check(
            "import_entries_error_check",
            sql`(${table.outcome} is not distinct from 'failed') = (${table.error} is not null)`,
        ),
    ],
)

export const digests = pgTable(
    "digests",
    {
        id: text("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => users.id),
        frequency: text("frequency").notNull(),
        periodStart: timestamp("period_start", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
        periodEnd: timestamp("period_end", {
            withTimezone: true,
            mode: "date",
        }).notNull(),
        createdAt: timestamp("created_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        unique("digests_user_id_period_start_unique").on(
            table.userId,
            table.periodStart,
        ),
        check(
            "digests_frequency_check",
            sql`${table.frequency} in ('daily', 'weekly')`,
        ),
        check(
            "digests_period_check",
            sql`${table.periodEnd} > ${table.periodStart}`,
        ),
    ],
)

export const digestPosts = pgTable(
    "digest_posts",
    {
        digestId: text("digest_id")
            .notNull()
            .references(() => digests.id),
        postId: text("post_id").notNull(),
        rssLink: text("rss_link").notNull(),
        position: integer("position").notNull(),
    },
    (table) => [
        primaryKey({
            name: "digest_posts_pkey",
            columns: [table.digestId, table.postId],
        }),
        unique("digest_posts_digest_id_position_unique").on(
            table.digestId,
            table.position,
        ),
        foreignKey({
            name: "digest_posts_post_fk",
            columns: [table.postId, table.rssLink],
            foreignColumns: [posts.id, posts.rssLink],
        }),
        check("digest_posts_position_check", sql`${table.position} >= 0`),
    ],
)

export const notifications = pgTable(
    "notifications",
    {
        id: text("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => users.id),
        type: text("type").notNull(),
        /** Idempotency key: one notification per (user, key). */
        dedupeKey: text("dedupe_key").notNull(),
        postId: text("post_id"),
        rssLink: text("rss_link").references(() => sources.rssLink),
        digestId: text("digest_id").references(() => digests.id),
        payload: jsonb("payload").notNull().default({}),
        readAt: timestamp("read_at", { withTimezone: true, mode: "date" }),
        createdAt: timestamp("created_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        unique("notifications_user_id_dedupe_key_unique").on(
            table.userId,
            table.dedupeKey,
        ),
        // (user, post) is enough: `posts.id` is the primary key, so a Post id is
        // globally unique, not only per Source (digestsNotificationsSchema.test.ts).
        uniqueIndex("notifications_user_id_post_id_new_post_unique")
            .on(table.userId, table.postId)
            .where(sql`${table.type} = 'new_post'`),
        uniqueIndex("notifications_user_id_digest_id_unique").on(
            table.userId,
            table.digestId,
        ),
        foreignKey({
            name: "notifications_post_fk",
            columns: [table.postId, table.rssLink],
            foreignColumns: [posts.id, posts.rssLink],
        }),
        index("notifications_user_id_created_at_idx").on(
            table.userId,
            table.createdAt,
            table.id,
        ),
        index("notifications_user_id_unread_idx")
            .on(table.userId)
            .where(sql`${table.readAt} is null`),
        check(
            "notifications_type_check",
            sql`${table.type} in ('digest', 'new_post', 'new_posts_burst')`,
        ),
        check(
            "notifications_target_check",
            sql`(${table.type} = 'new_post' and ${table.postId} is not null and ${table.rssLink} is not null and ${table.digestId} is null)
            or (${table.type} = 'new_posts_burst' and ${table.postId} is null and ${table.rssLink} is not null and ${table.digestId} is null)
            or (${table.type} = 'digest' and ${table.postId} is null and ${table.rssLink} is null and ${table.digestId} is not null)`,
        ),
    ],
)

/**
 * The number of each user's latest change to their Notifications, which orders
 * unread counts. Only the triggers on `notifications` write it (migration
 * 0023), so every way of changing them counts, in the same transaction. The
 * row stays locked until that commits: one user's changes commit in order.
 */
export const notificationSequences = pgTable("notification_sequences", {
    // Cascades for an API instance from before this table that erases an account.
    userId: text("user_id")
        .primaryKey()
        .references(() => users.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
})

export const emailDeliveries = pgTable(
    "email_deliveries",
    {
        id: text("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => users.id),
        notificationId: text("notification_id").references(
            () => notifications.id,
        ),
        digestId: text("digest_id").references(() => digests.id),
        status: text("status").notNull().default("pending"),
        attempts: integer("attempts").notNull().default(0),
        lastError: text("last_error"),
        createdAt: timestamp("created_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp("updated_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
        sentAt: timestamp("sent_at", { withTimezone: true, mode: "date" }),
    },
    (table) => [
        unique("email_deliveries_notification_id_unique").on(
            table.notificationId,
        ),
        unique("email_deliveries_digest_id_unique").on(table.digestId),
        index("email_deliveries_status_updated_at_idx").on(
            table.status,
            table.updatedAt,
        ),
        check(
            "email_deliveries_status_check",
            sql`${table.status} in ('pending', 'sending', 'sent', 'skipped', 'failed')`,
        ),
        check(
            "email_deliveries_target_check",
            sql`(${table.notificationId} is null) <> (${table.digestId} is null)`,
        ),
        check("email_deliveries_attempts_check", sql`${table.attempts} >= 0`),
    ],
)

/** Browsers a user receives push notifications in (`PushDevice`). */
export const pushDevices = pgTable(
    "push_devices",
    {
        id: text("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => users.id),
        /**
         * The browser's address at its push service. Unique: a browser belongs
         * to the account that registered it last.
         */
        endpoint: text("endpoint").notNull().unique(),
        /** The browser's public key and secret, which payloads are encrypted with. */
        p256dh: text("p256dh").notNull(),
        auth: text("auth").notNull(),
        /** From the User-Agent at registration; null when it names none we know. */
        browser: text("browser"),
        os: text("os"),
        createdAt: timestamp("created_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
        /** When its push service answered that the browser is gone; see `PushDeviceRepository`. */
        goneAt: timestamp("gone_at", { withTimezone: true, mode: "date" }),
    },
    (table) => [index("push_devices_user_id_idx").on(table.userId)],
)

export const imageAssets = pgTable(
    "image_assets",
    {
        /** SHA-256 hex of the origin URL. */
        originUrlHash: text("origin_url_hash").primaryKey(),
        originUrl: text("origin_url").notNull(),
        /** SHA-256 hex of the fetched bytes; the bucket keys derive from it. */
        contentHash: text("content_hash"),
        /**
         * Bucket object keys by size: `160`, `480`, `1200`, only those the
         * image's uses need; sizes collapsed into one file share its key (#80).
         */
        variants: jsonb("variants").notNull().default({}),
        status: text("status").notNull().default("pending"),
        attempts: integer("attempts").notNull().default(0),
        lastError: text("last_error"),
        createdAt: timestamp("created_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp("updated_at", {
            withTimezone: true,
            mode: "date",
        })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        index("image_assets_status_updated_at_idx").on(
            table.status,
            table.updatedAt,
        ),
        check(
            "image_assets_status_check",
            sql`${table.status} in ('pending', 'ready', 'failed')`,
        ),
        check(
            "image_assets_ready_check",
            sql`${table.status} <> 'ready' or ${table.contentHash} is not null`,
        ),
        check("image_assets_attempts_check", sql`${table.attempts} >= 0`),
    ],
)

/**
 * Bucket objects no image asset lists any more (originals, duplicate copies,
 * #80), waiting for `images:prune` to delete them from object storage.
 */
export const imageObjectDeletions = pgTable("image_object_deletions", {
    key: text("key").primaryKey(),
    createdAt: timestamp("created_at", {
        withTimezone: true,
        mode: "date",
    })
        .notNull()
        .defaultNow(),
    /**
     * The `images:prune` run deleting its object; the key stays queued until
     * the delete succeeds, and any other run claims it again.
     */
    claimedBy: text("claimed_by"),
})
