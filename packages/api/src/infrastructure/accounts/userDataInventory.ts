import { eq, getTableColumns, inArray, sql } from "drizzle-orm"
import type { PgTable } from "drizzle-orm/pg-core"
import type { Database } from "../db/database.js"
import {
    digestPosts,
    digests,
    emailDeliveries,
    imageAssets,
    imageObjectDeletions,
    importEntries,
    importRuns,
    muteRules,
    notifications,
    platformAlerts,
    platformRefreshes,
    notificationSequences,
    posts,
    pushDevices,
    searchIndexChanges,
    sessions,
    noticeLeases,
    siteWaits,
    signInCodes,
    sourceHistories,
    sources,
    subscriptions,
    topics,
    userPosts,
    users,
} from "../db/schema.js"

/** Everything an inventory entry may need to find one account's rows. */
export type AccountExportScope = {
    userId: string
    email: string
    /** Sources the user ever subscribed to, including removed Subscriptions. */
    sourceLinks: string[]
}

export type AccountEraseScope = AccountExportScope & {
    /** Sources nobody else ever subscribed to (domain `exclusiveSourceLinks`). */
    exclusiveSourceLinks: string[]
}

type Query<Scope> = (db: Database, scope: Scope) => Promise<unknown>

export type InventoryEntry = {
    table: PgTable
    /** Section in the account export, or why the table is deliberately left out. */
    export:
        | { section: string; rows: Query<AccountExportScope> }
        | { excluded: string }
    /** Removes the account's rows, or explains why a table with no user data is kept. */
    erase: Query<AccountEraseScope> | { retained: string }
}

/**
 * The single list of where account data lives. Every schema table appears exactly
 * once; `userDataInventory.test.ts` fails otherwise. Parents come before children:
 * export reads in this order and erasure runs in reverse, which satisfies foreign keys.
 *
 * Adding user data (for example Post notes) means adding one entry here and one seed
 * fixture in `test/support/accountDataFixtures.ts`.
 */
export const userDataInventory: InventoryEntry[] = [
    {
        table: users,
        export: {
            section: "profile",
            rows: (db, scope) =>
                db.select().from(users).where(eq(users.id, scope.userId)),
        },
        erase: (db, scope) =>
            db.delete(users).where(eq(users.id, scope.userId)),
    },
    {
        table: sessions,
        export: { excluded: "Session token hashes are authentication secrets" },
        erase: (db, scope) =>
            db.delete(sessions).where(eq(sessions.userId, scope.userId)),
    },
    {
        table: signInCodes,
        export: { excluded: "Sign-in code hashes are authentication secrets" },
        erase: (db, scope) =>
            db.delete(signInCodes).where(eq(signInCodes.email, scope.email)),
    },
    {
        table: sources,
        export: {
            section: "sources",
            rows: (db, scope) =>
                db
                    .select({
                        rssLink: sources.rssLink,
                        title: sources.title,
                        kind: sources.kind,
                        imageUrl: sources.imageUrl,
                        lastFetchAt: sources.lastFetchAt,
                    })
                    .from(sources)
                    .where(within(sources.rssLink, scope.sourceLinks)),
        },
        erase: (db, scope) =>
            db
                .delete(sources)
                .where(within(sources.rssLink, scope.exclusiveSourceLinks)),
    },
    {
        table: sourceHistories,
        export: {
            excluded:
                "Progress of loading a Source's older Posts: shared crawl state with no account data",
        },
        erase: (db, scope) =>
            db
                .delete(sourceHistories)
                .where(
                    within(sourceHistories.rssLink, scope.exclusiveSourceLinks),
                ),
    },
    {
        table: platformRefreshes,
        export: {
            excluded:
                "How many refreshes of each platform worked: no account data",
        },
        erase: {
            retained: "Counts that name platforms, not readers or Sources",
        },
    },
    {
        table: platformAlerts,
        export: {
            excluded:
                "When the operator was told about a platform: no account data",
        },
        erase: { retained: "Operator state that names platforms, not readers" },
    },
    {
        table: noticeLeases,
        export: {
            excluded:
                "What we agreed with YouTube's hub for a channel: no account data",
        },
        erase: {
            retained:
                "Names channels, not readers; one nobody follows any more is deleted once the hub was told to stop, or when its lease ends",
        },
    },
    {
        table: siteWaits,
        export: {
            excluded: "Sites that asked the crawler to wait: no account data",
        },
        erase: {
            retained: "Shared crawl state that names sites, not readers",
        },
    },
    {
        table: posts,
        export: {
            section: "posts",
            rows: (db, scope) =>
                db
                    .select({
                        id: posts.id,
                        rssLink: posts.rssLink,
                        title: posts.title,
                        link: posts.link,
                        pubDate: posts.pubDate,
                        content: posts.content,
                        contentSnippet: posts.contentSnippet,
                        summary: posts.summary,
                        imageUrl: posts.imageUrl,
                        discoveredAt: posts.discoveredAt,
                        isShort: posts.isShort,
                    })
                    .from(posts)
                    .where(within(posts.rssLink, scope.sourceLinks)),
        },
        erase: (db, scope) =>
            db
                .delete(posts)
                .where(within(posts.rssLink, scope.exclusiveSourceLinks)),
    },
    {
        // Before Subscriptions, which reference Topics; nested Topics are erased
        // in one statement, so their parent references never block it.
        table: topics,
        export: {
            section: "topics",
            rows: (db, scope) =>
                db.select().from(topics).where(eq(topics.userId, scope.userId)),
        },
        erase: (db, scope) =>
            db.delete(topics).where(eq(topics.userId, scope.userId)),
    },
    {
        table: subscriptions,
        export: {
            section: "subscriptions",
            rows: (db, scope) =>
                db
                    .select()
                    .from(subscriptions)
                    .where(eq(subscriptions.userId, scope.userId)),
        },
        erase: (db, scope) =>
            db
                .delete(subscriptions)
                .where(eq(subscriptions.userId, scope.userId)),
    },
    {
        // Before UserPosts, which reference the rule that muted them.
        table: muteRules,
        export: {
            section: "muteRules",
            rows: (db, scope) =>
                db
                    .select()
                    .from(muteRules)
                    .where(eq(muteRules.userId, scope.userId)),
        },
        erase: (db, scope) =>
            db.delete(muteRules).where(eq(muteRules.userId, scope.userId)),
    },
    {
        table: userPosts,
        export: {
            section: "userPosts",
            rows: (db, scope) =>
                db
                    .select(exportedUserPostColumns)
                    .from(userPosts)
                    .where(eq(userPosts.userId, scope.userId)),
        },
        erase: (db, scope) =>
            db.delete(userPosts).where(eq(userPosts.userId, scope.userId)),
    },
    {
        table: importRuns,
        export: {
            section: "importRuns",
            rows: (db, scope) =>
                db
                    .select()
                    .from(importRuns)
                    .where(eq(importRuns.userId, scope.userId)),
        },
        erase: (db, scope) =>
            db.delete(importRuns).where(eq(importRuns.userId, scope.userId)),
    },
    {
        table: importEntries,
        export: {
            section: "importEntries",
            rows: (db, scope) =>
                db
                    .select()
                    .from(importEntries)
                    .where(inArray(importEntries.runId, userRunIds(db, scope))),
        },
        erase: (db, scope) =>
            db
                .delete(importEntries)
                .where(inArray(importEntries.runId, userRunIds(db, scope))),
    },
    {
        table: digests,
        export: {
            section: "digests",
            rows: (db, scope) =>
                db
                    .select()
                    .from(digests)
                    .where(eq(digests.userId, scope.userId)),
        },
        erase: (db, scope) =>
            db.delete(digests).where(eq(digests.userId, scope.userId)),
    },
    {
        table: digestPosts,
        export: {
            section: "digestPosts",
            rows: (db, scope) =>
                db
                    .select()
                    .from(digestPosts)
                    .where(
                        inArray(digestPosts.digestId, userDigestIds(db, scope)),
                    ),
        },
        erase: (db, scope) =>
            db
                .delete(digestPosts)
                .where(inArray(digestPosts.digestId, userDigestIds(db, scope))),
    },
    {
        // Before `notifications`: erasing those still raises the number.
        table: notificationSequences,
        export: {
            excluded:
                "Upkeep of the unread count: how many times the notifications changed, which are exported themselves",
        },
        erase: (db, scope) =>
            db
                .delete(notificationSequences)
                .where(eq(notificationSequences.userId, scope.userId)),
    },
    {
        table: notifications,
        export: {
            section: "notifications",
            rows: (db, scope) =>
                db
                    .select()
                    .from(notifications)
                    .where(eq(notifications.userId, scope.userId)),
        },
        erase: (db, scope) =>
            db
                .delete(notifications)
                .where(eq(notifications.userId, scope.userId)),
    },
    {
        table: emailDeliveries,
        export: {
            excluded:
                "Send status of notification and Digest emails; the notifications and Digests themselves are exported",
        },
        erase: (db, scope) =>
            db
                .delete(emailDeliveries)
                .where(eq(emailDeliveries.userId, scope.userId)),
    },
    {
        table: pushDevices,
        export: {
            section: "pushDevices",
            // Without the address and keys: whoever has them can send to the browser.
            rows: (db, scope) =>
                db
                    .select({
                        id: pushDevices.id,
                        browser: pushDevices.browser,
                        os: pushDevices.os,
                        createdAt: pushDevices.createdAt,
                    })
                    .from(pushDevices)
                    .where(eq(pushDevices.userId, scope.userId)),
        },
        erase: (db, scope) =>
            db.delete(pushDevices).where(eq(pushDevices.userId, scope.userId)),
    },
    {
        table: imageAssets,
        export: {
            excluded:
                "Archived provider images are a shared crawl cache keyed by image URL and hold no account data",
        },
        erase: {
            retained:
                "Archived provider images are shared by every reader of a Source and hold no account data",
        },
    },
    {
        table: imageObjectDeletions,
        export: {
            excluded:
                "Bucket objects of the shared image archive waiting for deletion hold no account data",
        },
        erase: {
            retained:
                "Bucket objects of the shared image archive waiting for deletion hold no account data",
        },
    },
    {
        table: searchIndexChanges,
        export: {
            excluded: "Search upkeep: shared Post ids with no account data",
        },
        erase: {
            retained:
                "Its rows make `search.sync` remove the search copies of erased Posts; they hold shared Post ids only and go once processed",
        },
    },
]

/** Every UserPost column but `read_batch`, an internal Undo token with no meaning to the reader. */
const { readBatch: _readBatch, ...exportedUserPostColumns } =
    getTableColumns(userPosts)

function userRunIds(db: Database, scope: Pick<AccountExportScope, "userId">) {
    return db
        .select({ id: importRuns.id })
        .from(importRuns)
        .where(eq(importRuns.userId, scope.userId))
}

function userDigestIds(
    db: Database,
    scope: Pick<AccountExportScope, "userId">,
) {
    return db
        .select({ id: digests.id })
        .from(digests)
        .where(eq(digests.userId, scope.userId))
}

function within(column: Parameters<typeof inArray>[0], values: string[]) {
    return values.length > 0 ? inArray(column, values) : sql`false`
}
