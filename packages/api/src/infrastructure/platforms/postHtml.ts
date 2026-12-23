/** Builds a short social Post's HTML; the web sanitizes it again. */

export function escapeHtml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
}

/** `url` when it is an http(s) address, normalized. */
export function webUrl(url: unknown): string | undefined {
    if (typeof url !== "string") return undefined
    try {
        const parsed = new URL(url)
        return parsed.protocol === "https:" || parsed.protocol === "http:"
            ? parsed.toString()
            : undefined
    } catch {
        return undefined
    }
}

/** A link around escaped `html`; only `html` when `url` is not a web address. */
export function linkHtml(url: unknown, html: string): string {
    const href = webUrl(url)
    return href ? `<a href="${escapeHtml(href)}">${html}</a>` : html
}

/** Escaped inline HTML as paragraphs: blank lines split them, others break. */
export function paragraphsHtml(html: string): string {
    return html
        .trim()
        .split(/\n\s*\n/)
        .filter((paragraph) => paragraph.trim().length > 0)
        .map(
            (paragraph) =>
                `<p>${paragraph.trim().replaceAll("\n", "<br>")}</p>`,
        )
        .join("")
}

export function imageHtml(image: {
    url: unknown
    alt?: string
    width?: number
    height?: number
}): string {
    const src = webUrl(image.url)
    if (!src) return ""
    const size =
        Number.isInteger(image.width) && Number.isInteger(image.height)
            ? ` width="${image.width}" height="${image.height}"`
            : ""
    return `<img src="${escapeHtml(src)}" alt="${escapeHtml(image.alt ?? "")}"${size}>`
}

/** A linked page: its picture, title and description. */
export function cardHtml(card: {
    url: unknown
    title?: string
    description?: string
    image?: string | null
}): string {
    const url = webUrl(card.url)
    if (!url) return ""
    const image = card.image ? imageHtml({ url: card.image }) : ""
    const words = card.description?.trim()
    return (
        (image ? `<p>${linkHtml(url, image)}</p>` : "") +
        `<p>${linkHtml(url, `<strong>${escapeHtml(card.title?.trim() || url)}</strong>`)}` +
        `${words ? `<br>${escapeHtml(words)}` : ""}</p>`
    )
}

/**
 * A quoted post's plain text under its author's name, which stands above
 * the quote: the web puts quotation marks inside it.
 */
export function quoteHtml(quoted: {
    url: unknown
    name?: string
    text?: string
}): string {
    const url = webUrl(quoted.url)
    const name = quoted.name || url
    if (!name) return ""
    return (
        `<p>${linkHtml(url, `<strong>${escapeHtml(name)}</strong>`)}</p>` +
        (quoted.text
            ? `<blockquote>${paragraphsHtml(escapeHtml(quoted.text))}</blockquote>`
            : "")
    )
}
