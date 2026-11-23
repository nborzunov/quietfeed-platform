import { InvalidPageCursor } from "../../domain/pagination.js"

/** Keyset position: a timestamp plus a unique id as tie-breaker. */
export type CursorPosition = { at: Date; id: string }

export function encodePageCursor(position: CursorPosition): string {
    return Buffer.from(
        JSON.stringify([position.at.toISOString(), position.id]),
    ).toString("base64url")
}

/** Throws InvalidPageCursor for anything `encodePageCursor` did not produce. */
export function decodePageCursor(cursor: string): CursorPosition {
    let value: unknown
    try {
        value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))
    } catch {
        throw new InvalidPageCursor()
    }
    if (
        !Array.isArray(value) ||
        value.length !== 2 ||
        typeof value[0] !== "string" ||
        typeof value[1] !== "string"
    )
        throw new InvalidPageCursor()
    const at = new Date(value[0])
    if (Number.isNaN(at.getTime())) throw new InvalidPageCursor()
    return { at, id: value[1] }
}
