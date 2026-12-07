import { InvalidPageCursor } from "../../domain/pagination.js"

/** Keyset position: a timestamp plus a unique id as tie-breaker. */
export type CursorPosition = { at: Date; id: string }
/** A position whose time may be unknown (an undated Post). */
export type NullableCursorPosition = { at: Date | null; id: string }

export function encodePageCursor(position: NullableCursorPosition): string {
    return Buffer.from(
        JSON.stringify([position.at?.toISOString() ?? null, position.id]),
    ).toString("base64url")
}

/** Like `decodePageCursor`, but also accepts a position without a time. */
export function decodeNullablePageCursor(
    cursor: string,
): NullableCursorPosition {
    const value = parseCursor(cursor)
    if (value[0] === null) return { at: null, id: value[1] }
    const at = new Date(value[0])
    if (Number.isNaN(at.getTime())) throw new InvalidPageCursor()
    return { at, id: value[1] }
}

function parseCursor(cursor: string): [string | null, string] {
    let value: unknown
    try {
        value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))
    } catch {
        throw new InvalidPageCursor()
    }
    if (
        !Array.isArray(value) ||
        value.length !== 2 ||
        (typeof value[0] !== "string" && value[0] !== null) ||
        typeof value[1] !== "string"
    )
        throw new InvalidPageCursor()
    return [value[0], value[1]]
}

/** Throws InvalidPageCursor for anything `encodePageCursor` did not produce. */
export function decodePageCursor(cursor: string): CursorPosition {
    const position = decodeNullablePageCursor(cursor)
    if (position.at === null) throw new InvalidPageCursor()
    return { at: position.at, id: position.id }
}
