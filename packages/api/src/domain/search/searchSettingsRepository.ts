import type { SearchSettings } from "./searchSettings.js"

/** Stored on the user's row: every user has search settings (defaults until changed). */
export interface SearchSettingsRepository {
    /** Null only when the user does not exist. */
    find(userId: string): Promise<SearchSettings | null>
    /** False when the user no longer exists (callers raise `MissingUser`). */
    save(settings: SearchSettings): Promise<boolean>
}
