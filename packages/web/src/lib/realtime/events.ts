/*
 * Live event types, taken from the API's event payloads so a payload change
 * fails `pnpm check` here. Payloads carry ids and counts; consumers refetch
 * details over REST.
 *
 * Importing from `packages/api/src`: type-only (`import type`), as here, which
 * disappears at build time. Runtime imports are allowed only from files that
 * import nothing, so the web bundle never pulls in API code:
 * `api/src/domain/subscriptions/notifyChange.ts` (in `notifications/rules.ts`)
 * and `api/src/api/errorCodes.ts` (its `ERROR_CODES`, in `api-failure.test.ts`;
 * `api-failure.ts` imports only its type). `notifications/rules.shared.test.ts`
 * checks that both stay import-free.
 */
import type {
	EventPayloadName,
	EventPayloads,
} from '../../../../api/src/domain/events/payloads.ts'

export type RealtimeEvents = EventPayloads
export type RealtimeEventName = EventPayloadName

/** Every event the stream can carry; `pnpm check` fails if it drifts from the API. */
export const REALTIME_EVENT_NAMES = [
	'notification.created',
	'unread.changed',
	'source.refreshState',
	'source.olderPosts',
	'posts.discovered',
	'userPost.changed',
	'userPosts.readChanged',
	'import.progress',
] as const satisfies readonly RealtimeEventName[]

type Missing = Exclude<RealtimeEventName, (typeof REALTIME_EVENT_NAMES)[number]>
export const realtimeEventNamesComplete: [Missing] extends [never]
	? true
	: Missing = true

/** First frame of every stream (`ready`). */
export type { ReadyMessage } from '../../../../api/src/api/eventsProtocol.ts'

export type NotificationCreatedEvent = RealtimeEvents['notification.created']
export type UnreadChangedEvent = RealtimeEvents['unread.changed']
export type SourceRefreshStateEvent = RealtimeEvents['source.refreshState']
export type SourceOlderPostsEvent = RealtimeEvents['source.olderPosts']
export type PostsDiscoveredEvent = RealtimeEvents['posts.discovered']
export type UserPostChangedEvent = RealtimeEvents['userPost.changed']
export type ImportProgressEvent = RealtimeEvents['import.progress']
export type UserPostsReadChangedEvent = RealtimeEvents['userPosts.readChanged']
