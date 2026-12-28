import { decodeHTML } from "entities"

/*
 * Reads the HTML of feeds in one pass. Patterns that look for the end of a tag
 * start over at each `<`: with thousands of them and no `>`, that holds up the
 * server for seconds.
 */

/** Where one of some places comes next, for positions that only grow. */
function finder(find: (from: number) => number): (from: number) => number {
    let found = -1
    return (from) => {
        if (found < from) {
            const next = find(from)
            found = next < 0 ? Infinity : next
        }
        return found
    }
}

function next(html: string, pattern: RegExp): (from: number) => number {
    return finder((from) => {
        pattern.lastIndex = from
        return pattern.exec(html)?.index ?? -1
    })
}

/**
 * The address of the first `<img>` that has one: the last `src` before the
 * tag's first `>`, as polling has always picked it.
 */
export function firstPictureIn(html: string): string | undefined {
    const nextSource = next(html, /\bsrc\s*=\s*[^\s>]/gi)
    const images = /<img\b/gi
    for (;;) {
        const image = images.exec(html)
        if (!image) return undefined
        const close = html.indexOf(">", images.lastIndex)
        const end = close < 0 ? html.length : close
        let source = -1
        for (
            let at = nextSource(images.lastIndex);
            at < end;
            at = nextSource(at + 1)
        )
            source = at
        if (source >= 0) return addressAt(html, source)
        images.lastIndex = end
    }
}

function addressAt(html: string, source: number): string | undefined {
    const address = /src\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/iy
    address.lastIndex = source
    const match = address.exec(html)
    return match?.[1] ?? match?.[2] ?? match?.[3]
}

/** Without its tags; a `<` that no `>` follows stays. */
export function withoutTags(html: string): string {
    return cutTags(html, next(html, />/g), () => Infinity)
}

/** The text of an item's HTML, with a new line where a block starts or ends. */
export function htmlSnippet(html: string): string {
    const text = linesAtBlocks(html)
    const stripped = cutTags(text, next(text, />/g), next(text, ODD_LINE_END))
    return decodeHTML(stripped).trim()
}

/** These end a tag's reading: rss-parser's patterns don't go past them. */
const ODD_LINE_END = /[\r\u2028\u2029]/g

function cutTags(
    html: string,
    nextClose: (from: number) => number,
    nextStop: (from: number) => number,
): string {
    let text = ""
    let from = 0
    let open = html.indexOf("<")
    while (open >= 0) {
        const close = nextClose(open)
        const stop = nextStop(open)
        if (close === Infinity) break
        if (close < stop) {
            text += html.slice(from, open)
            from = close + 1
            open = html.indexOf("<", from)
        } else open = html.indexOf("<", stop)
    }
    return text + html.slice(from)
}

function linesAtBlocks(html: string): string {
    const blocks =
        /[^\n]<\/?(?:h|br|p|ul|ol|li|blockquote|section|table|tr|div)/g
    // The end of a tag with more text on its line.
    const nextClose = next(html, />[^\n]/g)
    const nextStop = next(html, ODD_LINE_END)
    let text = ""
    let from = 0
    for (;;) {
        const block = blocks.exec(html)
        if (!block) break
        const close = nextClose(blocks.lastIndex)
        if (close === Infinity) break
        if (close < nextStop(blocks.lastIndex)) {
            text += `${html.slice(from, block.index + 1)}\n${html[close + 1]}`
            from = close + 2
            blocks.lastIndex = from
        } else blocks.lastIndex = block.index + 1
    }
    return text + html.slice(from)
}
