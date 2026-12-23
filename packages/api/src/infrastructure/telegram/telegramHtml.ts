/** Finds things in Telegram's web pages and rebuilds what authors wrote. */
import { isText, type AnyNode, type Element } from "domhandler"
import { DomUtils, ElementType } from "htmlparser2"
import { escapeHtml, linkHtml, paragraphsHtml } from "../platforms/postHtml.js"

export type { Element }

const MARKS = new Set(["b", "strong", "i", "em", "u", "s", "del", "code"])
/** Stands in a title for words their author hid until they are tapped. */
const HIDDEN_WORDS = "…"

/** An element with words of its author: not a script or a style. */
function isTag(node: AnyNode): node is Element {
    return node.type === ElementType.Tag
}

export function hasClass(element: Element, name: string): boolean {
    return (element.attribs.class ?? "").split(/\s+/).includes(name)
}

export function allByClass(root: AnyNode, name: string): Element[] {
    return DomUtils.findAll((element) => hasClass(element, name), [root])
}

export function byClass(root: AnyNode, name: string): Element | undefined {
    return (
        DomUtils.findOne((element) => hasClass(element, name), [root]) ??
        undefined
    )
}

/** The picture an element shows as its background. */
export function background(element: Element | undefined): string | undefined {
    return element?.attribs.style?.match(
        /background-image:\s*url\(['"]?(https?:[^'")]+)/,
    )?.[1]
}

/** What `element` says, with its line breaks. */
export function plainText(element: AnyNode): string {
    if (isText(element)) return element.data
    if (!isTag(element)) return ""
    if (element.name === "br") return "\n"
    if (element.name === "tg-spoiler") return HIDDEN_WORDS
    const text = element.children.map(plainText).join("")
    return element.name === "blockquote" || element.name === "pre"
        ? `\n${text}\n`
        : text
}

/**
 * What `element` says as the HTML of a Post, keeping its author's marks.
 * Relative links, such as hashtags, start from `page`.
 */
export function richText(element: Element, page: string): string {
    let html = ""
    /** Inline HTML that is still to become paragraphs. */
    let inline = ""
    const endParagraphs = () => {
        html += paragraphsHtml(inline)
        inline = ""
    }
    const read = (nodes: readonly AnyNode[]) => {
        for (const node of nodes) {
            const tag = isTag(node) ? node : undefined
            if (tag?.name === "br") inline += "\n"
            else if (tag?.name === "div") read(tag.children)
            else if (tag?.name === "pre") {
                endParagraphs()
                html += `<pre>${escapeHtml(plainText(tag).trim())}</pre>`
            } else if (tag?.name === "blockquote") {
                endParagraphs()
                html += `<blockquote>${richText(tag, page)}</blockquote>`
            } else inline += inlineHtml(node, page)
        }
    }
    read(element.children)
    endParagraphs()
    return html
}

function inlineHtml(node: AnyNode, page: string): string {
    if (isText(node))
        // Telegram writes a line break as an element; others are the page's.
        return escapeHtml(node.data.replace(/\s*\n\s*/g, " "))
    if (!isTag(node)) return ""
    if (node.name === "br") return "<br>"
    if (hasClass(node, "emoji")) return escapeHtml(plainText(node))
    const inner = node.children.map((child) => inlineHtml(child, page)).join("")
    if (node.name === "a" && URL.canParse(node.attribs.href ?? "", page))
        return linkHtml(new URL(node.attribs.href!, page).toString(), inner)
    return MARKS.has(node.name)
        ? `<${node.name}>${inner}</${node.name}>`
        : inner
}
