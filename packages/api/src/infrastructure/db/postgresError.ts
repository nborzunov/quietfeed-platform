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
