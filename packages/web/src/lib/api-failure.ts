import { messages as m } from '#lib/i18n/en.ts'
// Import-free shared list of the API's codes (guarded by api/errors.test.ts).
import type { ErrorCode } from '../../../api/src/api/errorCodes.ts'

/**
 * How a failed API request reaches the reader. The API answers every failure
 * with a stable `error` code (packages/api/src/api/errors.ts); the client never
 * shows the server's `message`, it maps the code (or, without one, the status)
 * to catalog copy that says what happened and what to do next.
 */
export type ApiFailure = {
	/** HTTP status; 0 when no response arrived. */
	status: number
	/** The API's `error` code, or a client code (`offline`, `unreachable`). */
	code: string
	/** From `retry-after` (or a body `retryAt`), when the server said how long to wait. */
	retryAfterSeconds?: number
}

export type FailureKind =
	/** The browser is offline. */
	| 'offline'
	/** No answer from the API: network, proxy or the API process is down. */
	| 'unreachable'
	/** 503: the API is up but a dependency is down for a moment. */
	| 'unavailable'
	/** Any other 5xx. */
	| 'server'
	/** 429. */
	| 'rate-limited'
	/** 401 `signed-out`, or a 401 without a code: the session ended; the app returns to Sign in. */
	| 'signed-out'
	/** 403. */
	| 'forbidden'
	/** 404: the Source, Post, Digest or notification is gone. */
	| 'not-found'
	/** Any other 4xx: the reader's input or action was refused; shown inline. */
	| 'invalid'

export function failureKind(failure: ApiFailure): FailureKind {
	const { status, code } = failure
	if (code === 'offline') return 'offline'
	if (status === 0 || code === 'unreachable') return 'unreachable'
	// A 401 with another code (a wrong sign-in code) is the form's own failure.
	if (code === 'signed-out' || (status === 401 && !code)) return 'signed-out'
	if (status === 429) return 'rate-limited'
	// Import reports keep only the code.
	if (status === 503 || code === 'unavailable') return 'unavailable'
	if (status >= 500 || code === 'internal') return 'server'
	if (status === 403) return 'forbidden'
	if (status === 404 || code === 'not-subscribed') return 'not-found'
	return 'invalid'
}

/** "in 30 seconds", "in about 5 minutes"; "in a moment" when unknown or very short. */
export function waitPhrase(seconds: number | undefined): string {
	if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 5)
		return m.errors.waitMoment
	if (seconds < 60) return m.errors.waitSeconds(Math.ceil(seconds))
	if (seconds < 3600) return m.errors.waitMinutes(Math.ceil(seconds / 60))
	return m.errors.waitHours(Math.ceil(seconds / 3600))
}

/** Copy for a code that says no more than its status. */
const byStatus = (failure: ApiFailure) => byKind[failureKind(failure)](failure)

/**
 * Copy for every code the API answers. The type requires each shared code
 * (`ErrorCode`), so a new server code doesn't compile until it has copy here.
 */
const byCode: Record<ErrorCode, (failure: ApiFailure) => string> = {
	// Session and request: the status says it all.
	'signed-out': byStatus,
	forbidden: byStatus,
	'not-found': byStatus,
	'invalid-request': byStatus,
	'rate-limited': byStatus,
	unavailable: byStatus,
	internal: byStatus,
	// Adding a Source
	'invalid-link': () => m.errors.invalidLink,
	'invalid-youtube-link': () => m.errors.invalidYouTubeLink,
	'invalid-youtube-playlist': () => m.errors.invalidYouTubePlaylist,
	'invalid-spotify-link': () => m.errors.invalidSpotifyLink,
	'not-a-feed': () => m.errors.notAFeed,
	'no-feed-found': () => m.errors.noFeedFound,
	'personal-feed': () => m.errors.personalFeed,
	'podcast-not-found': () => m.errors.podcastNotFound,
	'podcast-without-feed': () => m.errors.podcastWithoutFeed,
	'youtube-unreadable': () => m.errors.youtubeUnreadable,
	'spotify-unreadable': () => m.errors.spotifyUnreadable,
	'invalid-profile-link': () => m.errors.invalidProfileLink,
	'profile-unreadable': () => m.errors.profileUnreadable,
	'profile-private': () => m.errors.profilePrivate,
	'source-unavailable': () => m.errors.sourceUnavailable,
	'source-removed': () => m.errors.sourceRemoved,
	'platform-off': () => m.errors.platformOff,
	'preview-required': () => m.errors.previewRequired,
	'already-subscribed': () => m.errors.alreadySubscribed,
	// Reading
	'not-subscribed': () => m.errors.notSubscribed,
	'post-not-found': () => m.errors.postNotFound,
	'notification-not-found': () => m.errors.notificationNotFound,
	'digest-not-found': () => m.errors.digestNotFound,
	'invalid-cursor': () => m.errors.listChanged,
	// Global search
	'search-unavailable': () => m.errors.searchUnavailable,
	// Topics
	'topic-not-found': () => m.errors.topicNotFound,
	'invalid-topic': () => m.errors.invalidTopic,
	'stale-topic-structure': () => m.errors.staleTopicStructure,
	// Importing Subscriptions
	'invalid-import-file': () => m.errors.invalidImportFile,
	'import-too-large': () => m.errors.importTooLarge,
	'import-too-many-feeds': () => m.errors.importTooManyFeeds,
	'import-empty': () => m.errors.importEmpty,
	'mute-rule-not-found': () => m.errors.muteRuleNotFound,
	'invalid-mute-rule': () => m.errors.invalidMuteRule,
	'too-many-mute-rules': () => m.errors.tooManyMuteRules,
	'shorts-not-supported': () => m.errors.shortsNotSupported,
	'import-running': () => m.errors.importRunning,
	'several-feeds': () => m.errors.severalFeeds,
	// Settings and account
	'invalid-timezone': () => m.errors.invalidTimezone,
	'invalid-digest-settings': () => m.errors.invalidDigestSettings,
	'invalid-settings': () => m.errors.invalidSettings,
	'invalid-push-device': () => m.errors.invalidPushDevice,
	'invalid-shortcut': () => m.errors.invalidShortcut,
	'shortcut-reserved': () => m.errors.shortcutReserved,
	'shortcut-conflict': () => m.errors.shortcutConflict,
	'not-confirmed': () => m.errors.notConfirmed,
	'invalid-token': () => m.errors.invalidUnsubscribeLink,
	// Sign-in
	'invalid-email': () => m.errors.invalidEmail,
	'invalid-code': () => m.errors.invalidCode,
	'too-soon': (failure) =>
		m.errors.codeTooSoon(waitPhrase(failure.retryAfterSeconds)),
	'mail-failed': () => m.errors.emailNotSent,
}

const byKind: Record<FailureKind, (failure: ApiFailure) => string> = {
	offline: () => m.errors.offline,
	unreachable: () => m.errors.unreachable,
	unavailable: () => m.errors.unavailable,
	server: () => m.errors.server,
	'rate-limited': (failure) =>
		m.errors.rateLimited(waitPhrase(failure.retryAfterSeconds)),
	'signed-out': () => m.errors.sessionEnded,
	forbidden: () => m.errors.forbidden,
	'not-found': () => m.errors.notFound,
	invalid: () => m.errors.invalidRequest,
}

function isErrorCode(code: string): code is ErrorCode {
	return Object.hasOwn(byCode, code)
}

/** The reader-facing sentence for a failure: what happened and what to do. */
export function failureMessage(failure: ApiFailure): string {
	if (isErrorCode(failure.code)) return byCode[failure.code](failure)
	return byStatus(failure)
}

/** Copy for a Source's last failed refresh (`refresh.error` code from `GET /feed`). */
export function refreshFailureMessage(code: string): string {
	if (code === 'source-unreachable') return m.errors.sourceUnreachable
	if (code === 'source-removed') return m.errors.sourceRemoved
	return m.errors.refreshFailed
}
