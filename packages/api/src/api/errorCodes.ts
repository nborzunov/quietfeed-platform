/*
 * Every `error` code the API answers a failure with. Clients branch on these
 * codes, so this list is shared with the web client: `lib/api-failure.ts`
 * imports the `ErrorCode` type (its copy map must cover every code), and
 * `api-failure.test.ts` imports `ERROR_CODES` at runtime to check each code
 * has its own copy. Keep this file free of imports so a runtime import never
 * pulls API code into the web.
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
    "invalid-youtube-playlist",
    "invalid-spotify-link",
    "not-a-feed",
    "no-feed-found",
    "personal-feed",
    "podcast-not-found",
    "podcast-without-feed",
    "youtube-unreadable",
    "spotify-unreadable",
    "invalid-profile-link",
    "profile-unreadable",
    "profile-private",
    "source-unavailable",
    "source-removed",
    "platform-off",
    "preview-required",
    "already-subscribed",
    // Reading
    "not-subscribed",
    "post-not-found",
    "notification-not-found",
    "digest-not-found",
    "invalid-cursor",
    "search-unavailable",
    // Topics
    "topic-not-found",
    "invalid-topic",
    "stale-topic-structure",
    // Importing Subscriptions
    "invalid-import-file",
    "import-too-large",
    "import-too-many-feeds",
    "import-empty",
    "import-running",
    "several-feeds",
    // Muting
    "mute-rule-not-found",
    "invalid-mute-rule",
    "too-many-mute-rules",
    "shorts-not-supported",
    // Settings and account
    "invalid-timezone",
    "invalid-digest-settings",
    "invalid-settings",
    "invalid-push-device",
    "invalid-shortcut",
    "shortcut-reserved",
    "shortcut-conflict",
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
export type CodedFailure = { error: ErrorCode }
