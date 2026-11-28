import assert from "node:assert/strict"
import { test } from "node:test"
import { is } from "drizzle-orm"
import { getTableConfig, PgTable, pgTable, text } from "drizzle-orm/pg-core"
import * as schema from "../db/schema.js"
import {
    accountFixtureIds,
    accountFixtures,
} from "../../test/support/accountDataFixtures.js"
import { userDataInventory } from "./userDataInventory.js"

/*
 * Guards that keep export and erasure complete as the schema grows. When one of these
 * fails after adding a table, add an inventory entry (and its seed fixture) rather than
 * changing the test.
 */

const tableName = (table: PgTable) => getTableConfig(table).name
const schemaTables: PgTable[] = (Object.values(schema) as unknown[]).filter(
    (value): value is PgTable => is(value, PgTable),
)
const inventoryNames = userDataInventory.map((entry) => tableName(entry.table))

/** A column that identifies a person even without a declared foreign key. */
const PERSONAL_COLUMN = /(^|_)(email|user_id)$/

/**
 * Tables that reference a user: by an email or user id column (with or without a
 * foreign key), or by a foreign key to another such table.
 */
function userLinkedTables(tables: PgTable[] = schemaTables): Set<string> {
    const linked = new Set(["users"])
    for (const table of tables) {
        const config = getTableConfig(table)
        if (config.columns.some((column) => PERSONAL_COLUMN.test(column.name)))
            linked.add(config.name)
    }
    let grew = true
    while (grew) {
        grew = false
        for (const table of tables) {
            const config = getTableConfig(table)
            if (linked.has(config.name)) continue
            const referencesUser = config.foreignKeys.some((key) =>
                linked.has(tableName(key.reference().foreignTable)),
            )
            if (!referencesUser) continue
            linked.add(config.name)
            grew = true
        }
    }
    return linked
}

test("every schema table is classified in the user data inventory exactly once", () => {
    const missing = schemaTables
        .map(tableName)
        .filter((name) => !inventoryNames.includes(name))
    assert.deepEqual(
        missing,
        [],
        `Add these tables to userDataInventory with an export and erase decision: ${missing.join(", ")}`,
    )
    const duplicates = inventoryNames.filter(
        (name, index) => inventoryNames.indexOf(name) !== index,
    )
    assert.deepEqual(duplicates, [], "Each table needs exactly one entry")
})

test("every table linked to a user is erased with the account", () => {
    const linked = userLinkedTables()
    const kept = userDataInventory
        .filter((entry) => typeof entry.erase !== "function")
        .map((entry) => tableName(entry.table))
        .filter((name) => linked.has(name))
    assert.deepEqual(
        kept,
        [],
        `These tables hold user data and must be erased: ${kept.join(", ")}`,
    )
})

test("the user-link detector recognises direct, email and transitive links", () => {
    const linked = userLinkedTables()
    for (const name of [
        "users",
        "sessions",
        "sign_in_codes",
        "subscriptions",
        "user_posts",
        "digests",
        "digest_posts",
        "notifications",
        "email_deliveries",
    ])
        assert.ok(linked.has(name), `${name} should be user-linked`)
    for (const name of ["sources", "posts", "image_assets"])
        assert.ok(!linked.has(name), `${name} is shared crawl data`)
})

test("the user-link detector catches future tables without declared foreign keys", () => {
    const contacts = pgTable("contacts", {
        id: text("id").primaryKey(),
        contactEmail: text("contact_email"),
    })
    const loose = pgTable("loose_notes", {
        id: text("id").primaryKey(),
        userId: text("user_id"),
    })
    const replies = pgTable("note_replies", {
        id: text("id").primaryKey(),
        noteId: text("note_id").references(() => loose.id),
    })
    const linked = userLinkedTables([...schemaTables, contacts, loose, replies])
    for (const name of ["contacts", "loose_notes", "note_replies"])
        assert.ok(linked.has(name), `${name} should be user-linked`)
})

test("export sections have unique names and exclusions explain themselves", () => {
    const sections = userDataInventory.flatMap((entry) =>
        "section" in entry.export ? [entry.export.section] : [],
    )
    assert.equal(new Set(sections).size, sections.length)
    for (const entry of userDataInventory) {
        if ("excluded" in entry.export)
            assert.ok(entry.export.excluded.trim().length > 20)
        if (typeof entry.erase !== "function")
            assert.ok(entry.erase.retained.trim().length > 20)
    }
})

test("parents precede children so reverse-order erasure satisfies foreign keys", () => {
    for (const [index, entry] of userDataInventory.entries()) {
        for (const key of getTableConfig(entry.table).foreignKeys) {
            const parent = tableName(key.reference().foreignTable)
            // A table that references itself (nested Topics) erases its rows in
            // one statement, where PostgreSQL checks the reference at its end.
            if (parent === tableName(entry.table)) continue
            assert.ok(
                inventoryNames.indexOf(parent) < index,
                `${tableName(entry.table)} must come after ${parent}`,
            )
        }
    }
})

test("every inventory table has a seed fixture covering owner and other users", () => {
    const fixtures = accountFixtures(accountFixtureIds("guard"))
    const missing = inventoryNames.filter((name) => !fixtures[name])
    assert.deepEqual(
        missing,
        [],
        `Add seed rows to test/support/accountDataFixtures.ts for: ${missing.join(", ")}`,
    )
    const extra = Object.keys(fixtures).filter(
        (name) => !inventoryNames.includes(name),
    )
    assert.deepEqual(extra, [])
    for (const entry of userDataInventory) {
        const name = tableName(entry.table)
        const fixture = fixtures[name]!
        if (typeof entry.erase !== "function") {
            // Retained tables hold no account data: every row is shared.
            assert.ok(fixture.shared.length > 0, `${name} needs shared rows`)
            continue
        }
        assert.ok(fixture.owner.length > 0, `${name} needs owner rows`)
        assert.ok(fixture.other.length > 0, `${name} needs another user's rows`)
    }
})
