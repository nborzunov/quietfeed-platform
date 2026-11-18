export function feedText(value: string): { content: string; contentSnippet: string; summary: string } {
    const content = value.trim()
    const flat = content.replace(/\s+/g, " ").trim()
    const contentSnippet = flat.length <= 240 ? flat : `${flat.slice(0, 239)}…`
    return { content, contentSnippet, summary: content }
}
