/*
 * What every file a reader may import comes down to, whatever its format: the
 * feeds it lists and the groups they are in.
 */

export type ImportedFeed = {
    link: string
    title?: string
    /** Index in `groups`; null outside any group. */
    group: number | null
}

/** A group becomes a Topic. */
export type ImportedGroup = { name: string; parent: number | null }

export type ImportedSubscriptions = {
    feeds: ImportedFeed[]
    groups: ImportedGroup[]
}

/** The longest title an import keeps for a feed. */
export const MAX_IMPORTED_TITLE_LENGTH = 500

export class InvalidImportFile extends Error {
    constructor() {
        super("This file is neither OPML nor a list of YouTube subscriptions")
    }
}

export class ImportFileTooLarge extends Error {
    constructor() {
        super("This file is larger than an import may be")
    }
}

export class TooManyImportedFeeds extends Error {
    constructor() {
        super("This file lists more feeds than an import may hold")
    }
}

export class NoImportedFeeds extends Error {
    constructor() {
        super("This file lists no feeds")
    }
}

/** Text of a file as it can be stored: PostgreSQL stores no NUL. */
export function importedText(value: string | undefined, length: number) {
    const text = (value ?? "").replaceAll("\0", "").trim()
    return [...text].slice(0, length).join("").trim()
}
