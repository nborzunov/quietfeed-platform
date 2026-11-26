import assert from "node:assert/strict"
import { test } from "node:test"
import {
    confirmErasure,
    ErasureNotConfirmed,
    exclusiveSourceLinks,
} from "../../domain/accounts/account.js"
import { User } from "../../domain/users/user.js"
import type { AccountDataStore, AccountLog } from "./accountDeps.js"
import { deleteAccount } from "./deleteAccount.js"
import { exportAccountData } from "./exportAccount.js"

const now = new Date("2026-11-23T12:00:00.000Z")
const user = new User({ id: "u1", email: "reader@example.com", createdAt: now })

function harness(options: { failErase?: boolean; failMail?: boolean } = {}) {
    const events: string[] = []
    const logs: { level: string; fields: object; message: string }[] = []
    const accountData: AccountDataStore = {
        async collect() {
            return { profile: [{ id: "u1" }], notes: [] }
        },
        async erase(target) {
            events.push(`erase:${target.id}`)
            if (options.failErase) throw new Error("database down")
        },
    }
    const log: AccountLog = {
        info: (fields, message) =>
            logs.push({ level: "info", fields, message }),
        error: (fields, message) =>
            logs.push({ level: "error", fields, message }),
    }
    return {
        events,
        logs,
        log,
        deps: {
            accountData,
            now: () => now,
            mailer: {
                async sendAccountDeleted(email: string) {
                    events.push(`mail:${email}`)
                    if (options.failMail) throw new Error("mail down")
                },
            },
            transaction: async <T>(work: () => Promise<T>) => {
                events.push("begin")
                const result = await work()
                events.push("commit")
                return result
            },
        },
    }
}

test("erasure requires the account email, ignoring case and surrounding space", () => {
    assert.doesNotThrow(() => confirmErasure(user, "  Reader@Example.COM "))
    for (const typed of [
        "",
        "reader",
        "other@example.com",
        "reader@example.co",
    ])
        assert.throws(() => confirmErasure(user, typed), ErasureNotConfirmed)
})

test("only Sources nobody else ever subscribed to are exclusive", () => {
    assert.deepEqual(
        exclusiveSourceLinks("u1", [
            { userId: "u1", rssLink: "a" },
            { userId: "u1", rssLink: "b" },
            { userId: "u2", rssLink: "b" },
            { userId: "u2", rssLink: "c" },
        ]),
        ["a"],
    )
})

test("deleting erases inside a transaction, then notifies the owner", async () => {
    const { deps, events, log, logs } = harness()
    await deleteAccount({ user, confirmation: user.email }, deps, log)
    assert.deepEqual(events, [
        "begin",
        "erase:u1",
        "commit",
        "mail:reader@example.com",
    ])
    assert.deepEqual(logs, [
        { level: "info", fields: { userId: "u1" }, message: "account erased" },
    ])
})

test("an unconfirmed deletion erases nothing", async () => {
    const { deps, events, log } = harness()
    await assert.rejects(
        deleteAccount({ user, confirmation: "someone@else.com" }, deps, log),
        ErasureNotConfirmed,
    )
    assert.deepEqual(events, [])
})

test("a failed notice does not undo or fail the erasure, and logs no email", async () => {
    const { deps, events, log, logs } = harness({ failMail: true })
    await deleteAccount({ user, confirmation: user.email }, deps, log)
    assert.ok(events.includes("commit"))
    assert.equal(logs.at(-1)?.level, "error")
    assert.ok(
        !JSON.stringify(logs.map((l) => [l.fields, l.message])).includes("@"),
    )
})

test("a failed erasure sends no notice", async () => {
    const { deps, events, log } = harness({ failErase: true })
    await assert.rejects(
        deleteAccount({ user, confirmation: user.email }, deps, log),
        /database down/,
    )
    assert.ok(!events.some((event) => event.startsWith("mail:")))
})

test("the full export wraps every collected section in a versioned envelope", async () => {
    const { deps } = harness()
    assert.deepEqual(await exportAccountData(user, deps), {
        formatVersion: 2,
        exportedAt: "2026-11-23T12:00:00.000Z",
        sections: { profile: [{ id: "u1" }], notes: [] },
    })
})
