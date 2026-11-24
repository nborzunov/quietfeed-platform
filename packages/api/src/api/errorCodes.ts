/*
 * Every `error` code the API answers a failure with. Clients branch on these
 * codes, so this list is shared with the web client
 * (`packages/web/src/lib/api-failure.ts` maps each one to reader copy). Keep this
 * file free of imports: the web bundle includes it.
 */

export const ERROR_CODES = [
    // Session and request
    "signed-out",
    "forbidden",
    "not-found",
    "invalid-request",
    "rate-limited",
    "unavailable",
    "internal",
    // Adding a Source
    "invalid-link",
    "invalid-youtube-link",
    "invalid-spotify-link",
    "not-a-feed",
    "youtube-unreadable",
    "spotify-unreadable",
    "source-unavailable",
    "source-removed",
    "preview-required",
    "already-subscribed",
    // Reading
    "not-subscribed",
    "post-not-found",
    "notification-not-found",
    "digest-not-found",
    "invalid-cursor",
    // Settings and account
    "invalid-timezone",
    "invalid-digest-settings",
    "invalid-settings",
    "not-confirmed",
    "invalid-token",
    // Sign-in
    "invalid-email",
    "invalid-code",
    "too-soon",
    "mail-failed",
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

/** A failure body whose `error` is one of the shared codes. */
export type CodedFailure = { error: ErrorCode; message: string }
