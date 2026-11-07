function errorCode(error: unknown): string | undefined {
    if (typeof error !== "object" || error === null || !("code" in error)) return undefined
    if (typeof error.code !== "string") return undefined
    return error.code
}

export function isUniqueViolation(error: unknown): boolean {
    let current: unknown = error
    while (typeof current === "object" && current !== null) {
        if (errorCode(current) === "23505") return true
        if (!("cause" in current)) return false
        current = current.cause
    }
    return false
}
