import { channelIdFromLink, youtubeFeedLink } from "../sources/sourceLink.js"
import {
    InvalidImportFile,
    MAX_IMPORTED_TITLE_LENGTH,
    TooManyImportedFeeds,
    importedText,
    type ImportedFeed,
    type ImportedSubscriptions,
} from "./importedSubscriptions.js"

/*
 * What Google Takeout's `subscriptions.csv` means here: one YouTube channel in
 * each row, by its id, its page and its name. Takeout translates the header, so
 * the columns are told apart by what they hold.
 */

const channelAt = (address: string) =>
    URL.canParse(address) ? channelIdFromLink(address) : undefined

/** Which cell holds what, if the row is a channel's. */
function columnsOf(row: readonly string[]) {
    const page = row.findIndex((cell) => channelAt(cell) !== undefined)
    if (page < 0) return undefined
    const id = row.indexOf(channelAt(row[page]!)!)
    if (id < 0) return undefined
    const title = row.findIndex((_, index) => index !== page && index !== id)
    return { page, title }
}

/** The channels of a Takeout list, each once. Throws `InvalidImportFile` for any other table. */
export function takeoutSubscriptions(
    rows: readonly (readonly string[])[],
    { maxFeeds }: { maxFeeds: number },
): ImportedSubscriptions {
    const cells = rows.map((row) => row.map((cell) => cell.trim()))
    const feeds = new Map<string, ImportedFeed>()
    for (const row of cells) {
        const columns = columnsOf(row)
        if (!columns) continue
        const link = youtubeFeedLink(channelAt(row[columns.page]!)!)
        const title = importedText(
            row[columns.title]?.replace(/\s+/g, " "),
            MAX_IMPORTED_TITLE_LENGTH,
        )
        if (!feeds.has(link))
            feeds.set(link, { link, group: null, ...(title ? { title } : {}) })
    }
    if (feeds.size === 0) throw new InvalidImportFile()
    if (feeds.size > maxFeeds) throw new TooManyImportedFeeds()
    return { feeds: [...feeds.values()], groups: [] }
}
