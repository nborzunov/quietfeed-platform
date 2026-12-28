/**
 * Which provider image URLs belong to a Post or Source, in the one normalized
 * form used both when archiving them and when looking up their archive.
 */
import type { ImageUse } from "./imageSizes.js"

/** Inline images archived per Post; later ones stay on the provider. */
export const MAX_INLINE_IMAGES = 20

const MAX_URL_LENGTH = 2048

/**
 * The normalized absolute http(s) URL of an image reference, or undefined when it
 * cannot be archived (other schemes, credentials, unparseable or overlong).
 */
export function archivableImageUrl(
    raw: string | undefined,
    base?: string,
): string | undefined {
    const value = raw?.trim()
    if (!value) return undefined
    const url = parseUrl(value) ?? (base ? parseUrl(value, base) : undefined)
    if (!url) return undefined
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined
    if (url.username || url.password) return undefined
    url.hash = ""
    const normalized = url.toString()
    if (normalized.length > MAX_URL_LENGTH) return undefined
    return normalized
}

function parseUrl(value: string, base?: string): URL | undefined {
    try {
        return new URL(value, base)
    } catch {
        return undefined
    }
}

type ImgTag = {
    /** Offsets of the whole `<img ...>` tag in the HTML. */
    start: number
    end: number
    attributes: Attribute[]
}

type Attribute = {
    name: string
    /** Decoded value; undefined for a bare attribute. */
    value?: string
    start: number
    end: number
}

const ATTRIBUTE =
    /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

/**
 * Where the `<img ...>` tags are; a `>` in quotes doesn't end one. A place
 * that a tag without an end went through is not looked at again, so that a
 * broken text of thousands of them takes one pass.
 */
function* imgTagPlaces(
    html: string,
): Generator<{ start: number; end: number }> {
    const opening = /<img\b/gi
    const mark = /[>"']/g
    const markFrom = (from: number) => {
        mark.lastIndex = from
        return mark.exec(html)?.index ?? -1
    }
    const endless = new Set<number>()
    let first = -1
    for (;;) {
        const match = opening.exec(html)
        if (!match) return
        if (first < opening.lastIndex) first = markFrom(opening.lastIndex)
        if (first < 0) return
        let at = first
        const passed: number[] = []
        while (at >= 0 && html[at] !== ">" && !endless.has(at)) {
            passed.push(at)
            const quoteEnd = html.indexOf(html[at]!, at + 1)
            at = quoteEnd < 0 ? -1 : markFrom(quoteEnd + 1)
        }
        if (at >= 0 && html[at] === ">") {
            yield { start: match.index, end: at + 1 }
            opening.lastIndex = at + 1
        } else for (const place of passed) endless.add(place)
    }
}

function imgTags(html: string): ImgTag[] {
    const tags: ImgTag[] = []
    for (const { start, end } of imgTagPlaces(html)) {
        const tag = html.slice(start, end)
        const attributes: Attribute[] = []
        // Skip "<img" and the closing ">" (or "/>").
        const body = tag.slice(4, tag.length - 1)
        for (const attribute of body.matchAll(ATTRIBUTE)) {
            const raw = attribute[2] ?? attribute[3] ?? attribute[4]
            attributes.push({
                name: attribute[1]!.toLowerCase(),
                value: raw === undefined ? undefined : decodeEntities(raw),
                start: start + 4 + attribute.index,
                end: start + 4 + attribute.index + attribute[0].length,
            })
        }
        tags.push({ start, end, attributes })
    }
    return tags
}

const NAMED_ENTITIES: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
}

function decodeEntities(value: string): string {
    return value.replace(
        /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
        (entity, code: string) => {
            if (code[0] === "#") {
                const point =
                    code[1] === "x" || code[1] === "X"
                        ? Number.parseInt(code.slice(2), 16)
                        : Number.parseInt(code.slice(1), 10)
                if (!Number.isFinite(point) || point > 0x10ffff) return entity
                return String.fromCodePoint(point)
            }
            return NAMED_ENTITIES[code.toLowerCase()] ?? entity
        },
    )
}

function escapeAttribute(value: string): string {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll('"', "&quot;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
}

function srcOf(tag: ImgTag): Attribute | undefined {
    return tag.attributes.find((attribute) => attribute.name === "src")
}

/** Normalized URLs of `<img src>` in article HTML, relative ones resolved against `base`. */
export function inlineImageUrls(html: string, base?: string): string[] {
    const urls = new Set<string>()
    for (const tag of imgTags(html)) {
        const url = archivableImageUrl(srcOf(tag)?.value, base)
        if (url) urls.add(url)
    }
    return [...urls]
}

/**
 * Article HTML with each `<img src>` that `replacement` maps swapped for the new URL.
 * Its `srcset` is dropped so browsers do not pick a provider candidate instead.
 * Everything else is left as it was; the reader still sanitizes the result.
 */
export function replaceInlineImages(
    html: string,
    base: string | undefined,
    replacement: (originUrl: string) => string | undefined,
): string {
    let result = ""
    let cursor = 0
    for (const tag of imgTags(html)) {
        const src = srcOf(tag)
        const origin = archivableImageUrl(src?.value, base)
        const next = origin ? replacement(origin) : undefined
        if (!src || !next) continue
        result += html.slice(cursor, tag.start)
        let rebuilt = ""
        let position = tag.start
        for (const attribute of tag.attributes) {
            if (attribute === src) {
                rebuilt += html.slice(position, attribute.start)
                rebuilt += `src="${escapeAttribute(next)}"`
                position = attribute.end
            } else if (
                attribute.name === "srcset" ||
                attribute.name === "data-srcset"
            ) {
                rebuilt += html.slice(position, attribute.start)
                position = attribute.end
            }
        }
        rebuilt += html.slice(position, tag.end)
        result += rebuilt
        cursor = tag.end
    }
    return result + html.slice(cursor)
}

/** Every image URL of a Post worth archiving: its own image, then inline article images. */
export function postImageOrigins(post: {
    imageUrl?: string
    link: string
    content: string
}): string[] {
    const urls = new Set<string>()
    const own = archivableImageUrl(post.imageUrl)
    if (own) urls.add(own)
    for (const url of inlineImageUrls(post.content, post.link).slice(
        0,
        MAX_INLINE_IMAGES,
    )) {
        urls.add(url)
    }
    return [...urls]
}

export function sourceImageOrigins(source: { imageUrl?: string }): string[] {
    const own = archivableImageUrl(source.imageUrl)
    return own ? [own] : []
}

/** How each normalized image URL is shown; an URL without an entry may be shown any way. */
export type ImageUses = ReadonlyMap<string, readonly ImageUse[]>

/**
 * The uses of every image of these Posts and Sources (#80): a Post's or
 * Source's own image, and any URL in `artwork`, is artwork; an image in a
 * Post's text is inline. An URL used both ways has both.
 */
export function imageUses(input: {
    posts?: readonly { imageUrl?: string; link: string; content: string }[]
    sources?: readonly { imageUrl?: string }[]
    artwork?: readonly string[]
}): Map<string, ImageUse[]> {
    const uses = new Map<string, ImageUse[]>()
    const add = (url: string | undefined, use: ImageUse) => {
        if (!url) return
        const known = uses.get(url) ?? []
        if (!known.includes(use)) uses.set(url, [...known, use])
    }
    for (const source of input.sources ?? [])
        add(archivableImageUrl(source.imageUrl), "artwork")
    for (const post of input.posts ?? []) {
        add(archivableImageUrl(post.imageUrl), "artwork")
        for (const url of inlineImageUrls(post.content, post.link).slice(
            0,
            MAX_INLINE_IMAGES,
        ))
            add(url, "inline")
    }
    for (const url of input.artwork ?? [])
        add(archivableImageUrl(url), "artwork")
    return uses
}
