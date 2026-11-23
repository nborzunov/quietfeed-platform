/** Parses ADMIN_EMAILS: comma-separated, case-insensitive, blanks ignored. */
export function parseAdminEmails(value: string | undefined): Set<string> {
    return new Set(
        (value ?? "")
            .split(",")
            .map((email) => email.trim().toLowerCase())
            .filter((email) => email.length > 0),
    )
}

export function isAdminEmail(
    email: string | undefined,
    admins: ReadonlySet<string>,
): boolean {
    return email !== undefined && admins.has(email.trim().toLowerCase())
}
