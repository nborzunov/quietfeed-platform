/*
 * Live event types, taken from the API's event payloads so a payload change
 * fails `pnpm check` here. Payloads carry ids and counts; consumers refetch
 * details over REST.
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
	'posts.discovered',
	'userPost.changed',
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
export type PostsDiscoveredEvent = RealtimeEvents['posts.discovered']
export type UserPostChangedEvent = RealtimeEvents['userPost.changed']
