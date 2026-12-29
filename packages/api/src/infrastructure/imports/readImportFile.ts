import type { ReadImportFile } from "../../application/imports/importSubscriptions.js"
import { opmlSubscriptions } from "../../domain/imports/opmlSubscriptions.js"
import { takeoutSubscriptions } from "../../domain/imports/takeoutSubscriptions.js"
import { readCsv } from "./readCsv.js"
import { readOpml } from "./readOpml.js"

/** OPML is XML, so it starts with `<`; any other text is read as Takeout's CSV. */
export const readImportFile: ReadImportFile = (text, { maxFeeds }) => {
    if (!/^\uFEFF?\s*</.test(text))
        return takeoutSubscriptions(readCsv(text), { maxFeeds })
    const { outlines, ownExport } = readOpml(text)
    return opmlSubscriptions(outlines, { maxFeeds, ownExport })
}
