import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { migrationsFolder } from "./migrationsFolder.js"

/*
 * Drizzle runs only the migrations dated after the last one a database has.
 * One merged behind a later-dated one is skipped there without an error, while
 * a new database runs them all. After such a merge, delete the branch's
 * migration and generate it again.
 */
test("every migration is dated after the one before it, so no database skips it", () => {
    const { entries } = JSON.parse(
        readFileSync(join(migrationsFolder(), "meta/_journal.json"), "utf8"),
    ) as { entries: { idx: number; when: number; tag: string }[] }
    assert.ok(entries.length > 0)
    for (const [index, { idx, when, tag }] of entries.entries()) {
        assert.equal(idx, index, tag)
        assert.ok(tag.startsWith(`${String(index).padStart(4, "0")}_`), tag)
        const before = entries[index - 1]
        assert.ok(!before || when > before.when, `${tag} would be skipped`)
    }
})
