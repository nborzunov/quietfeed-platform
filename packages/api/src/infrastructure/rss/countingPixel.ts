/**
 * Whether an `<img>` is a counting pixel: an invisible picture that tells a
 * site its article was opened. The first of these that applies decides:
 *
 * 1. its style hides it, or makes its width or height 0 to 1 px: a pixel;
 * 2. its attributes don't make both 0 to 1 px: a picture;
 * 3. both are 0 and its style or `sizes` gives a real size, as Next.js writes
 *    responsive pictures: a picture;
 * 4. otherwise a pixel.
 *
 * Reads a value of any length in one pass.
 */
export function isCountingPixel(img: Record<string, string>): boolean {
    const style = readStyle(img.style ?? "")
    const width = style.get("width") ?? ""
    const height = style.get("height") ?? ""
    if (style.get("display") === "none" || isTiny(width) || isTiny(height))
        return true

    const sides = [img.width, img.height].map((side = "") =>
        Number.parseFloat(side),
    )
    if (!sides.every((side) => side <= 1)) return false
    // A size of 1 is the file's own, not a placeholder for the style's.
    if (sides.some((side) => side !== 0)) return true
    const natural = width === "auto" && height === "auto"
    return !(
        natural ||
        [width, height, defaultSize(img.sizes ?? "")].some(isRealSize)
    )
}

/** 0 in any unit, or up to 1 px; a number without a unit is meant as px. */
function isTiny(size: string): boolean {
    const amount = Number.parseFloat(size)
    if (amount === 0) return true
    const number = size.endsWith("px") ? size.slice(0, -2) : size
    return amount > 0 && amount <= 1 && !Number.isNaN(Number(number))
}

/** Gives a size, unlike `auto` or `inherit`, and not a pixel's. */
const isRealSize = (size: string) => /[1-9]/.test(size) && !isTiny(size)

/** The size `sizes` ends with, which applies when no condition before it does. */
function defaultSize(sizes: string): string {
    const text = sizes.trim().toLowerCase()
    return text.slice(
        Math.max(text.lastIndexOf(" "), text.lastIndexOf(",")) + 1,
    )
}

/** The value of each property in a `style`, the one that wins in a browser. */
function readStyle(style: string): Map<string, string> {
    const winners = new Map<string, { value: string; important: boolean }>()
    for (const declaration of declarationsIn(withoutComments(style))) {
        const colon = declaration.indexOf(":")
        if (colon < 0) continue
        const name = declaration.slice(0, colon).trim().toLowerCase()
        const text = declaration.slice(colon + 1).toLowerCase()
        const mark = text.indexOf("!")
        const value = (mark < 0 ? text : text.slice(0, mark)).trim()
        const important =
            mark >= 0 && text.slice(mark + 1).trim() === "important"
        if (!value || (winners.get(name)?.important && !important)) continue
        winners.set(name, { value, important })
    }
    return new Map([...winners].map(([name, { value }]) => [name, value]))
}

function withoutComments(style: string): string {
    const [start = "", ...rest] = style.split("/*")
    const kept = rest.map((part) => {
        const end = part.indexOf("*/")
        return end < 0 ? "" : part.slice(end + 2)
    })
    return [start, ...kept].join(" ")
}

/** Split at each `;` that is not in quotes or brackets, as in `url(data:…;…)`. */
function declarationsIn(style: string): string[] {
    const declarations: string[] = []
    let from = 0
    let depth = 0
    for (let at = 0; at < style.length; at++) {
        const char = style[at]!
        if (char === '"' || char === "'") {
            const end = style.indexOf(char, at + 1)
            if (end < 0) break
            at = end
        } else if (char === "(") depth++
        else if (char === ")") depth = Math.max(0, depth - 1)
        else if (char === ";" && depth === 0) {
            declarations.push(style.slice(from, at))
            from = at + 1
        }
    }
    return [...declarations, style.slice(from)]
}
