/**
 * The longest title taken from a short Post's text, in whole characters:
 * what a list row shows in its two lines, so no words fall between the
 * title and the snippet.
 */
const MAX_TITLE = 70
const MAX_SNIPPET = 240

const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" })

/**
 * Splits `text` after at most `max` characters, at the last space when one
 * is near the end, so a word is not cut (text without spaces is).
 */
function splitText(text: string, max: number): [start: string, rest: string] {
    const whole = Array.from(characters.segment(text), ({ segment }) => segment)
    if (whole.length <= max) return [text, ""]
    const cut = whole.slice(0, max).join("")
    if (text[cut.length] === " ") return [cut, text.slice(cut.length).trim()]
    const space = cut.lastIndexOf(" ")
    const end = space > cut.length / 2 ? space : cut.length
    return [text.slice(0, end).trimEnd(), text.slice(end).trim()]
}

const flat = (text: string) => text.replace(/\s+/g, " ").trim()

/**
 * The title and snippet of a short social Post, which has no title of its
 * own: its first line, trimmed when long, then what the title left out, so
 * a list row never says the same thing twice.
 */
export function shortPostText(text: string): {
    title: string
    contentSnippet: string
} {
    const [firstLine = "", ...lines] = text.trim().split(/\r?\n/)
    const [title, cutOff] = splitText(flat(firstLine), MAX_TITLE)
    const after = flat(lines.join(" "))
    const rest = cutOff ? flat(`…${cutOff} ${after}`) : after
    const [snippet, more] = splitText(rest, MAX_SNIPPET)
    return {
        title: cutOff ? `${title}…` : title,
        contentSnippet: more ? `${snippet}…` : snippet,
    }
}
