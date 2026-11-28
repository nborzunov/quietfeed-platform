import {
    applyShortcutChange,
    cleanCustomShortcuts,
    effectiveBindings,
    isShortcutActionId,
    resetShortcut,
    type CustomShortcuts,
    type ShortcutActionId,
    type ShortcutBindings,
} from "./shortcutCatalog.js"

export type ShortcutRefusal =
    "unknown-action" | "invalid" | "reserved" | "conflict"

/** A key change the catalog rules refuse; `conflictWith` names the action that uses the key. */
export class ShortcutRefused extends Error {
    readonly reason: ShortcutRefusal
    readonly conflictWith?: ShortcutActionId

    constructor(reason: ShortcutRefusal, conflictWith?: ShortcutActionId) {
        super(
            {
                "unknown-action": "This action has no shortcut",
                invalid: "This is not a key you can use",
                reserved: "This key is kept for moving around the reader",
                conflict: "Another action already uses this key",
            }[reason],
        )
        this.reason = reason
        this.conflictWith = conflictWith
    }
}

/**
 * One account's keyboard shortcuts. Only keys that differ from the catalog
 * defaults are stored, so a new default reaches every reader who kept theirs.
 */
export class ShortcutSettings {
    readonly userId: string
    readonly custom: CustomShortcuts

    constructor(input: { userId: string; custom: unknown }) {
        this.userId = input.userId
        this.custom = cleanCustomShortcuts(input.custom)
    }

    static defaults(userId: string): ShortcutSettings {
        return new ShortcutSettings({ userId, custom: {} })
    }

    get bindings(): ShortcutBindings {
        return effectiveBindings(this.custom)
    }

    /** Throws `ShortcutRefused` for a malformed, reserved or used key. */
    change(actionId: string, binding: string): ShortcutSettings {
        const result = applyShortcutChange(this.custom, actionId, binding)
        if (!result.ok)
            throw new ShortcutRefused(
                result.reason,
                result.reason === "conflict" ? result.conflictWith : undefined,
            )
        return new ShortcutSettings({
            userId: this.userId,
            custom: result.custom,
        })
    }

    /** One action back to its default key; refuses only unknown actions. */
    reset(actionId: string): ShortcutSettings {
        if (!isShortcutActionId(actionId))
            throw new ShortcutRefused("unknown-action")
        return new ShortcutSettings({
            userId: this.userId,
            custom: resetShortcut(this.custom, actionId),
        })
    }

    resetAll(): ShortcutSettings {
        return ShortcutSettings.defaults(this.userId)
    }
}
