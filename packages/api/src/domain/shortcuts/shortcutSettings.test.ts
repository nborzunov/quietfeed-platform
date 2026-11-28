import assert from "node:assert/strict"
import { test } from "node:test"
import { ShortcutRefused, ShortcutSettings } from "./shortcutSettings.js"

test("defaults until changed", () => {
    const settings = ShortcutSettings.defaults("u1")
    assert.deepEqual(settings.custom, {})
    assert.equal(settings.bindings["post.next"], "j")
})

test("a change keeps only the custom key, in canonical form", () => {
    const settings = ShortcutSettings.defaults("u1").change(
        "subscription.refresh",
        "Shift+R",
    )
    assert.deepEqual(settings.custom, { "subscription.refresh": "shift+r" })
    assert.equal(settings.bindings["subscription.refresh"], "shift+r")
})

test("a used key is refused and names the action that uses it", () => {
    assert.throws(
        () =>
            ShortcutSettings.defaults("u1").change("subscription.refresh", "l"),
        (error) =>
            error instanceof ShortcutRefused &&
            error.reason === "conflict" &&
            error.conflictWith === "post.later",
    )
})

test("reserved, malformed and unknown changes are refused", () => {
    const settings = ShortcutSettings.defaults("u1")
    for (const [action, key, reason] of [
        ["post.next", "space", "reserved"],
        ["post.next", "ab", "invalid"],
        ["unsubscribe", "u", "unknown-action"],
    ])
        assert.throws(
            () => settings.change(action, key),
            (error) =>
                error instanceof ShortcutRefused && error.reason === reason,
        )
})

test("reset gives one action its default; reset all gives every action its default", () => {
    const settings = ShortcutSettings.defaults("u1")
        .change("subscription.refresh", "shift+r")
        .change("post.later", "shift+l")
    assert.deepEqual(settings.reset("post.later").custom, {
        "subscription.refresh": "shift+r",
    })
    assert.deepEqual(settings.resetAll().custom, {})
    assert.throws(() => settings.reset("unsubscribe"), ShortcutRefused)
})

test("stored values are cleaned when read", () => {
    const settings = new ShortcutSettings({
        userId: "u1",
        custom: { "post.next": "J", gone: "q", "post.later": 4 },
    })
    assert.deepEqual(settings.custom, { "post.next": "j" })
    assert.deepEqual(
        new ShortcutSettings({ userId: "u1", custom: null }).custom,
        {},
    )
})
