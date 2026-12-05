import assert from "node:assert/strict"
import { test } from "node:test"
import {
    applyShortcutChange,
    effectiveBindings,
    findConflict,
    parseBinding,
    SEQUENCE_TIMEOUT_MS,
    SHORTCUT_ACTIONS,
    shortcutAction,
} from "./shortcutCatalog.js"

test("the catalog holds the defaults from the spec", () => {
    const defaults = Object.fromEntries(
        SHORTCUT_ACTIONS.map((action) => [action.id, action.defaultBinding]),
    )
    assert.equal(defaults["post.next"], "j")
    assert.equal(defaults["post.previous"], "k")
    assert.equal(defaults["subscription.next"], "shift+j")
    assert.equal(defaults["subscription.previous"], "shift+k")
    assert.equal(defaults["post.toggleRead"], "m")
    assert.equal(defaults["post.favorite"], "f")
    assert.equal(defaults["post.later"], "s")
    assert.equal(defaults["post.openOriginal"], "v")
    assert.equal(defaults["subscription.refresh"], "r")
    assert.equal(defaults["list.markAllRead"], "shift+a")
    assert.equal(defaults["list.undo"], null)
    assert.equal(defaults["source.add"], "a")
    assert.equal(defaults["search.focus"], "/")
    assert.equal(defaults["kind.all"], "1")
    assert.equal(defaults["kind.podcast"], "4")
    assert.equal(defaults["go.newPosts"], "g n")
    assert.equal(defaults["go.favorites"], "g f")
    assert.equal(defaults["go.later"], "g l")
    assert.equal(defaults["go.digests"], null)
    assert.equal(defaults["go.notifications"], null)
    assert.equal(defaults["go.settings"], "g s")
    assert.equal(defaults["topics.toggle"], null)
    assert.equal(defaults["topics.show"], null)
    assert.equal(defaults["topics.organize"], null)
    assert.equal(defaults["help.shortcuts"], "?")
    assert.equal(SEQUENCE_TIMEOUT_MS, 1000)
})

test("the defaults are valid and never conflict with each other", () => {
    const ids = new Set<string>()
    for (const action of SHORTCUT_ACTIONS) {
        assert.ok(!ids.has(action.id), `${action.id} is listed once`)
        ids.add(action.id)
        if (action.defaultBinding !== null)
            assert.equal(
                parseBinding(action.defaultBinding),
                action.defaultBinding,
            )
    }
    const bindings = effectiveBindings({})
    for (const action of SHORTCUT_ACTIONS) {
        assert.equal(bindings[action.id], action.defaultBinding)
        if (action.defaultBinding === null) continue
        assert.equal(
            findConflict(bindings, action.id, action.defaultBinding),
            null,
            `${action.id} is free`,
        )
    }
})

test("an action without a default key gets one only when the reader chooses it", () => {
    assert.equal(effectiveBindings({})["topics.organize"], null)
    const chosen = applyShortcutChange({}, "topics.organize", "e")
    assert.deepEqual(chosen, { ok: true, custom: { "topics.organize": "e" } })
    assert.equal(
        effectiveBindings(chosen.ok ? chosen.custom : {})["topics.organize"],
        "e",
    )
})

test("dangerous actions have no shortcut", () => {
    for (const id of ["unsubscribe", "account.delete", "account.signOut"])
        assert.equal(shortcutAction(id), undefined)
})

test("bindings normalize modifiers, sequences and named keys", () => {
    assert.equal(parseBinding("J"), "j")
    assert.equal(parseBinding("Shift+A"), "shift+a")
    assert.equal(parseBinding("shift+ctrl+k"), "ctrl+shift+k")
    assert.equal(parseBinding("g  n"), "g n")
    assert.equal(parseBinding("?"), "?")
    assert.equal(parseBinding("Escape"), "escape")
    assert.equal(parseBinding("ctrl++"), "ctrl++")
})

test("malformed bindings are refused", () => {
    for (const value of [
        "",
        " ",
        "g n x",
        "shift+",
        "hyper+a",
        "ab",
        "ctrl+shift",
        "ctrl+g n",
        "a".repeat(80),
    ])
        assert.equal(parseBinding(value), null, value)
})

test("Space, the arrows and the navigation keys are reserved", () => {
    const bindings = effectiveBindings({})
    for (const value of [
        "space",
        "arrowleft",
        "arrowright",
        "arrowup",
        "arrowdown",
        "tab",
        "enter",
        "escape",
        "shift+tab",
    ])
        assert.deepEqual(
            applyShortcutChange({}, "post.next", value),
            { ok: false, reason: "reserved" },
            value,
        )
})

test("the player keeps Space and the arrows by default", () => {
    const bindings = effectiveBindings({})
    assert.equal(bindings["playback.toggle"], "space")
    assert.equal(bindings["playback.back"], "arrowleft")
    assert.equal(bindings["playback.forward"], "arrowright")
    // A used key is refused; a free key, and the default again, are allowed.
    const moved = applyShortcutChange({}, "playback.toggle", "k")
    assert.equal(moved.ok, false)
    const changed = applyShortcutChange({}, "playback.toggle", "shift+p")
    assert.ok(changed.ok)
    assert.deepEqual(
        applyShortcutChange(
            changed.ok ? changed.custom : {},
            "playback.toggle",
            "space",
        ),
        { ok: true, custom: {} },
    )
})

test("a key another action uses is refused and names that action", () => {
    const result = applyShortcutChange({}, "subscription.refresh", "s")
    assert.deepEqual(result, {
        ok: false,
        reason: "conflict",
        conflictWith: "post.later",
    })
})

test("a single key that starts a sequence conflicts with it, both ways", () => {
    const bindings = effectiveBindings({})
    assert.deepEqual(applyShortcutChange({}, "post.next", "g"), {
        ok: false,
        reason: "conflict",
        conflictWith: "go.newPosts",
    })
    assert.deepEqual(applyShortcutChange({}, "go.digests", "j x"), {
        ok: false,
        reason: "conflict",
        conflictWith: "post.next",
    })
})

test("changing a key stores it; choosing the default again drops the change", () => {
    const changed = applyShortcutChange({}, "subscription.refresh", "shift+r")
    assert.deepEqual(changed, {
        ok: true,
        custom: { "subscription.refresh": "shift+r" },
    })
    assert.ok(changed.ok)
    const back = applyShortcutChange(
        changed.custom,
        "subscription.refresh",
        "r",
    )
    assert.deepEqual(back, { ok: true, custom: {} })
})

test("an action may keep its own key", () => {
    assert.deepEqual(applyShortcutChange({}, "post.next", "j"), {
        ok: true,
        custom: {},
    })
})

test("unknown actions are refused", () => {
    assert.deepEqual(applyShortcutChange({}, "nope", "q"), {
        ok: false,
        reason: "unknown-action",
    })
})

test("a custom key wins over another action's default, which is left without a key", () => {
    // A later release may add an action whose default the reader already uses.
    const bindings = effectiveBindings({ "subscription.refresh": "j" })
    assert.equal(bindings["subscription.refresh"], "j")
    assert.equal(bindings["post.next"], null)
})

test("stored keys for removed actions or malformed values are ignored", () => {
    const bindings = effectiveBindings({ gone: "q", "post.next": "ab" })
    assert.equal(bindings["post.next"], "j")
    assert.equal("gone" in bindings, false)
})
