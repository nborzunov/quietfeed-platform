import { decodeHTML } from "entities"

/** Opening tags of elements whose content a reader never sees. */
const HIDDEN = /^<(script|style)[\s/>]/i

/**
 * The text of a Post's HTML: tags become spaces, entities their characters,
 * and runs of white space one space. Reads each character a fixed number of
 * times, whatever markup a feed sends.
 */
export function visibleText(html: string): string {
    const text: string[] = []
    let at = 0
    for (;;) {
        const open = html.indexOf("<", at)
        if (open === -1) break
        text.push(html.slice(at, open))
        const isComment = html.startsWith("<!--", open)
        if (!isComment && !/[a-z/!?]/i.test(html.charAt(open + 1))) {
            // Not a tag: "2 < 3".
            text.push("<")
            at = open + 1
            continue
        }
        const end = isComment
            ? after(html, "-->", open + 4)
            : tagEnd(html, open + 1)
        if (end === null) {
            // Nothing closes it. An open comment hides the rest, as in a browser.
            at = isComment ? html.length : open
            break
        }
        text.push(" ")
        const hidden = HIDDEN.exec(html.slice(open, open + 8))?.[1]
        at = hidden ? closingTag(html, hidden, end) : end
    }
    text.push(html.slice(at))
    return decodeHTML(text.join("")).replace(/\s+/g, " ").trim()
}

/** Where the element's closing tag starts, or the end when there is none. */
function closingTag(html: string, name: string, from: number): number {
    const closing = new RegExp(`</${name}`, "gi")
    closing.lastIndex = from
    return closing.exec(html)?.index ?? html.length
}

function after(html: string, mark: string, from: number): number | null {
    const found = html.indexOf(mark, from)
    return found === -1 ? null : found + mark.length
}

/** Just after the tag's `>`, skipping quoted attribute values; null when nothing closes it. */
function tagEnd(html: string, from: number): number | null {
    let at = from
    for (;;) {
        const next = html.slice(at, at + 1)
        if (next === "") return null
        if (next === ">") return at + 1
        if (next === '"' || next === "'") {
            const close = html.indexOf(next, at + 1)
            // An apostrophe nothing closes is an ordinary character.
            at = close === -1 ? at + 1 : close + 1
            continue
        }
        at += 1
    }
}
