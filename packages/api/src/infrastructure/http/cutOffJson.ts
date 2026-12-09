/**
 * `JSON.parse` failed where the text ends: the answer was cut off (a
 * connection closed early), not something other than JSON. Shared by the
 * WordPress REST and Substack archive readers, which judge answers alike.
 */
export function endsShort(error: unknown, text: string): boolean {
    if (!(error instanceof SyntaxError)) return false
    // An empty answer, or one that never began as JSON, was not cut off.
    if (!/^[[{]/.test(text.trimStart())) return false
    if (/end of JSON input/i.test(error.message)) return true
    const at = /at position (\d+)/.exec(error.message)?.[1]
    return at !== undefined && Number(at) >= text.trimEnd().length
}
