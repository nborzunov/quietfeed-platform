import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { ShortcutSettings } from "../../domain/shortcuts/shortcutSettings.js"
import { User } from "../../domain/users/user.js"
import { postgresTestDatabase } from "../../test/support/postgresTestDatabase.js"
import { PostgresUserRepository } from "../users/postgresUserRepository.js"
import { PostgresShortcutSettingsRepository } from "./postgresShortcutSettingsRepository.js"

const { connect, skip } = postgresTestDatabase()

test(
    "shortcuts default for a new account, persist per account and miss for an erased one",
    { skip },
    async () => {
        const { handle } = await connect()
        const users = new PostgresUserRepository(handle)
        const shortcuts = new PostgresShortcutSettingsRepository(handle)
        const id = randomUUID()
        const other = randomUUID()
        const createdAt = new Date("2026-11-28T12:00:00Z")
        await users.save(
            new User({ id, email: `${id}@example.test`, createdAt }),
        )
        await users.save(
            new User({ id: other, email: `${other}@example.test`, createdAt }),
        )

        assert.deepEqual((await shortcuts.find(id))?.custom, {})

        const changed = ShortcutSettings.defaults(id).change(
            "subscription.refresh",
            "shift+r",
        )
        assert.equal(await shortcuts.save(changed), true)
        assert.deepEqual((await shortcuts.find(id))?.custom, {
            "subscription.refresh": "shift+r",
        })
        assert.deepEqual((await shortcuts.find(other))?.custom, {})

        const gone = randomUUID()
        assert.equal(await shortcuts.find(gone), null)
        assert.equal(
            await shortcuts.save(ShortcutSettings.defaults(gone)),
            false,
        )
    },
)
