/*
 * Compile-time guard: the client types in api.ts must match the API contracts.
 * Nothing here runs; `pnpm check` fails when a contract and its client type drift.
 */
import type * as C from '../../../api/src/api/contracts/index.ts'
import type { PlatformName } from '../../../api/src/infrastructure/platforms/sourcePlatforms.ts'
import type { PartialHistory } from '../../../api/src/domain/sources/sourceLink.ts'
import type * as api from './api.ts'
import type { IntegrationSlug } from './help/integrations.ts'

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
type Expect<T extends true> = T
type Ok<T> = Omit<T, 'ok'>

export type ContractChecks = [
	/** Every platform the API reads has a page in Help, and so has every notice's. */
	Expect<PlatformName | PartialHistory extends IntegrationSlug ? true : false>,
	Expect<Same<api.PartialHistory, PartialHistory>>,
	Expect<Same<api.NotificationSettings, C.NotificationSettingsView>>,
	Expect<Same<api.DigestSettings, C.DigestSettings>>,
	Expect<Same<api.SubscriptionNotify, C.SubscriptionNotifyView>>,
	Expect<Same<api.SourceRef, C.SourceRef>>,
	Expect<Same<api.NotificationItem, C.NotificationItem>>,
	Expect<Same<api.NotificationType, C.NotificationType>>,
	Expect<Same<api.DigestSummary, C.DigestSummaryView>>,
	Expect<Same<api.DigestSourceGroup, C.DigestSourceGroup>>,
	Expect<Same<api.DigestPost, C.PostItem>>,
	Expect<Same<api.UnsubscribePurpose, C.UnsubscribePurpose>>,
	Expect<Same<api.UnsubscribeResult, Ok<C.UnsubscribeResult>>>,
	Expect<Same<api.PageQuery, C.PageQuery>>,
	Expect<Same<api.PostSummary, C.PostSummaryView>>,
	Expect<
		Same<
			Awaited<ReturnType<typeof api.savePlayback>>,
			Ok<C.ContractResponse<typeof C.savePlaybackContract>>
		>
	>,
	Expect<
		Same<
			{ userId: string; postId: string } & api.Playback,
			C.ContractBody<typeof C.savePlaybackContract>
		>
	>,
	Expect<Same<api.OpenedPost, C.OpenedPostView>>,
	Expect<Same<api.PostListName, C.PostListName>>,
	Expect<Same<api.PostListOrder, C.PostListOrderName>>,
	Expect<
		Same<api.PostPage, Ok<C.ContractResponse<typeof C.listPostsContract>>>
	>,
	Expect<
		Same<
			{ post: api.OpenedPost },
			Ok<C.ContractResponse<typeof C.getPostContract>>
		>
	>,
	Expect<
		Same<
			{ batchId: string; count: number },
			Ok<C.ContractResponse<typeof C.markListReadContract>>
		>
	>,
	Expect<
		Same<
			{ count: number },
			Ok<C.ContractResponse<typeof C.markPostsUnreadContract>>
		>
	>,
	Expect<
		Same<
			{ userId: string; batchId: string },
			C.ContractBody<typeof C.markPostsUnreadContract>
		>
	>,
	Expect<
		Same<
			{ userId: string } & Omit<api.PostListQuery, 'unread'> & {
					foundBefore: string
				},
			C.ContractBody<typeof C.markListReadContract>
		>
	>,
	Expect<
		Same<
			{ userId: string } & api.ListEndQuery,
			C.ContractBody<typeof C.reachListEndContract>
		>
	>,
	Expect<
		Same<
			{ loading: string[] },
			Ok<C.ContractResponse<typeof C.reachListEndContract>>
		>
	>,
	Expect<Same<api.ShortcutSettings, C.ShortcutSettingsView>>,
	Expect<Same<api.TopicNode, C.TopicView>>,
	Expect<Same<api.SubscriptionPlace, C.SubscriptionPlaceView>>,
	Expect<Same<api.TopicTree, C.TopicTreeView>>,
	Expect<
		Same<
			{ tree: api.TopicTree },
			Ok<C.ContractResponse<typeof C.getTopicsContract>>
		>
	>,
	Expect<
		Same<
			api.TopicStructure,
			C.ContractBody<typeof C.saveTopicStructureContract>
		>
	>,
	Expect<
		Same<api.TopicDestination, C.ContractBody<typeof C.moveTopicContract>>
	>,
	Expect<
		Same<
			{ shortcuts: api.ShortcutSettings },
			Ok<C.ContractResponse<typeof C.getShortcutsContract>>
		>
	>,
	Expect<
		Same<{ binding: string }, C.ContractBody<typeof C.updateShortcutContract>>
	>,
	Expect<
		Same<
			{ settings: api.NotificationSettings },
			Ok<C.ContractResponse<typeof C.getSettingsContract>>
		>
	>,
	Expect<
		Same<
			Partial<api.DigestSettings>,
			C.ContractBody<typeof C.updateDigestSettingsContract>
		>
	>,
	Expect<
		Same<
			{ subscriptions: api.SubscriptionNotify[] },
			Ok<C.ContractResponse<typeof C.listSubscriptionNotifyContract>>
		>
	>,
	Expect<
		Same<
			{ rssLink: string; notify?: boolean; email?: boolean },
			C.ContractBody<typeof C.updateSubscriptionNotifyContract>
		>
	>,
	Expect<
		Same<
			{ disabled: number },
			Ok<C.ContractResponse<typeof C.disableAllNotifyContract>>
		>
	>,
	Expect<
		Same<
			api.NotificationPage,
			Ok<C.ContractResponse<typeof C.listNotificationsContract>>
		>
	>,
	Expect<
		Same<
			{ unreadCount: number },
			Ok<C.ContractResponse<typeof C.getUnreadNotificationCountContract>>
		>
	>,
	Expect<
		Same<
			{ notificationId: string; readAt: string; unreadCount: number },
			Ok<C.ContractResponse<typeof C.markNotificationReadContract>>
		>
	>,
	Expect<
		Same<
			{ marked: number; unreadCount?: number },
			Ok<C.ContractResponse<typeof C.markAllNotificationsReadContract>>
		>
	>,
	Expect<
		Same<
			{ marked: number; unreadCount: number },
			Ok<C.ContractResponse<typeof C.markPostNotificationReadContract>>
		>
	>,
	Expect<
		Same<api.DigestPage, Ok<C.ContractResponse<typeof C.listDigestsContract>>>
	>,
	Expect<
		Same<api.DigestDetail, Ok<C.ContractResponse<typeof C.getDigestContract>>>
	>,
	Expect<
		Same<
			{ unreadTotal: number },
			Ok<C.ContractResponse<typeof C.getUnreadTotalContract>>
		>
	>,
	Expect<
		Same<
			api.UnsubscribeResult,
			Ok<C.ContractResponse<typeof C.applyUnsubscribeContract>>
		>
	>,
]
