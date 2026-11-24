function errorCode(error: unknown): string | undefined {
    if (typeof error !== "object" || error === null || !("code" in error))
        return undefined
    if (typeof error.code !== "string") return undefined
    return error.code
}

function matches(error: unknown, code: string, constraint?: string): boolean {
    let current: unknown = error
    while (typeof current === "object" && current !== null) {
        if (
            errorCode(current) === code &&
            (constraint === undefined ||
                ("constraint" in current && current.constraint === constraint))
        )
            return true
        if (!("cause" in current)) return false
        current = current.cause
    }
    return false
}

export function isUniqueViolation(error: unknown): boolean {
    return matches(error, "23505")
}

export function isForeignKeyViolation(
    error: unknown,
    constraint: string,
): boolean {
    return matches(error, "23503", constraint)
}

/** PostgreSQL SQLSTATE classes and socket codes that mean the database cannot serve now. */
const UNAVAILABLE_CODES = new Set([
    "ECONNREFUSED",
    "ECONNRESET",
    "ENOTFOUND",
    "ETIMEDOUT",
    "EAI_AGAIN",
    "57P01", // admin_shutdown
    "57P02", // crash_shutdown
    "57P03", // cannot_connect_now
    "53300", // too_many_connections
])

const UNAVAILABLE_MESSAGES = [
    "Connection terminated",
    "timeout exceeded when trying to connect",
    "Client has encountered a connection error",
]

/**
 * True when the database (or the pool in front of it) is unreachable, so the
 * request can succeed later unchanged. Follows `cause` chains (Drizzle wraps
 * driver errors).
 */
export function isDatabaseUnavailable(error: unknown): boolean {
    let current: unknown = error
    for (let depth = 0; depth < 5; depth += 1) {
        if (typeof current !== "object" || current === null) return false
        const code = errorCode(current)
        if (code && (UNAVAILABLE_CODES.has(code) || code.startsWith("08")))
            return true
        const message = "message" in current ? current.message : undefined
        if (
            typeof message === "string" &&
            UNAVAILABLE_MESSAGES.some((text) => message.includes(text))
        )
            return true
        if (!("cause" in current)) return false
        current = current.cause
    }
    return false
}
