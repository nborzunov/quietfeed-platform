import type { ShortcutSettings } from "./shortcutSettings.js"

/** Stored on the user's row: every user has shortcut settings (defaults until changed). */
export interface ShortcutSettingsRepository {
    /** Null only when the user does not exist. */
    find(userId: string): Promise<ShortcutSettings | null>
    /** False when the user no longer exists (callers raise `MissingUser`). */
    save(settings: ShortcutSettings): Promise<boolean>
}
