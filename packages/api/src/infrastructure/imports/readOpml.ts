import { Parser } from "htmlparser2"
import {
    InvalidOpml,
    type OpmlOutline,
} from "../../domain/imports/opmlSubscriptions.js"

/** Written by our own export on its root element. */
const OWN_NAMESPACE = "urn:media-crawler:opml"

/** The outlines of an OPML file's body. Throws `InvalidOpml` for any other text. */
export function readOpml(text: string): {
    outlines: OpmlOutline[]
    ownExport: boolean
} {
    const outlines: OpmlOutline[] = []
    /** The open elements; an outline's index, or null for any other element. */
    const open: { name: string; outline: number | null }[] = []
    let ownExport = false
    let hasBody = false
    const parser = new Parser(
        {
            onopentag(rawName, attributes) {
                const name = rawName.toLowerCase()
                if (open.length === 0) {
                    if (name !== "opml") throw new InvalidOpml()
                    ownExport =
                        Object.values(attributes).includes(OWN_NAMESPACE)
                }
                if (name === "body") hasBody = true
                let outline: number | null = null
                if (name === "outline" && hasBody) {
                    outline = outlines.length
                    outlines.push({
                        parent: open.at(-1)?.outline ?? null,
                        attributes: Object.fromEntries(
                            Object.entries(attributes).map(([key, value]) => [
                                key.toLowerCase(),
                                value,
                            ]),
                        ),
                    })
                }
                open.push({ name, outline })
            },
            onclosetag() {
                open.pop()
            },
        },
        { xmlMode: true },
    )
    parser.end(text.replace(/^\uFEFF/, ""))
    if (!hasBody) throw new InvalidOpml()
    return { outlines, ownExport }
}
