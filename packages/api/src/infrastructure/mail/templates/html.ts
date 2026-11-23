/**
 * Minimal HTML building for email templates. Interpolated values are escaped
 * unless they are `SafeHtml` (the result of another `markup` call), so Source
 * titles and Post content can never inject markup.
 */
export class SafeHtml {
    constructor(readonly value: string) {}

    toString(): string {
        return this.value
    }
}

type HtmlValue =
    SafeHtml | string | number | null | undefined | false | readonly HtmlValue[]

export function escapeHtml(value: string): string {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;")
}

function render(value: HtmlValue): string {
    if (value === null || value === undefined || value === false) return ""
    if (value instanceof SafeHtml) return value.value
    if (Array.isArray(value)) return value.map(render).join("")
    return escapeHtml(String(value))
}

/**
 * Tagged template: markup`<p>${title}</p>` escapes `title`; arrays are joined.
 * Not named `html`, because Prettier would reformat such templates and change the output.
 */
export function markup(
    strings: TemplateStringsArray,
    ...values: HtmlValue[]
): SafeHtml {
    let out = strings[0] ?? ""
    values.forEach((value, index) => {
        out += render(value) + (strings[index + 1] ?? "")
    })
    return new SafeHtml(out)
}

/** Only http(s) URLs become links; anything else (for example `javascript:`) is dropped. */
export function safeHref(url: string | undefined): string | undefined {
    if (!url) return undefined
    try {
        const parsed = new URL(url)
        if (parsed.protocol === "https:" || parsed.protocol === "http:")
            return parsed.toString()
    } catch {
        return undefined
    }
    return undefined
}
