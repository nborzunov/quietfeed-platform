/*
 * Compile-time guard: the client types in api.ts must match the API contracts.
 * Nothing here runs; `pnpm check` fails when a contract and its client type drift.
 */
import type * as C from '../../../api/src/api/contracts/index.ts'
import type {
	PartialHistory,
	PlatformName,
} from '../../../api/src/domain/sources/sourceLink.ts'
import type * as api from './api.ts'
import type { IntegrationSlug } from './help/integrations.ts'

/** `T` with intersections and `Omit`s written out, so equal shapes compare equal. */
type Plain<T> = T extends object ? { [K in keyof T]: Plain<T[K]> } : T
/**
 * True only for identical shapes. Assignability both ways is not enough: a renamed
 * optional field (`feedTitle?` → `title?`) stays assignable in both directions.
 */
type Same<A, B> =
	(<T>() => T extends Plain<A> ? 1 : 2) extends <T>() => T extends Plain<B>
		? 1
		: 2
		? true
		: false
type Expect<T extends true> = T
/** The body without `ok`; of each answer, when there are several. */
type Ok<T> = T extends unknown ? Omit<T, 'ok'> : never
/** What a client function resolves to. */
type Result<F extends (...args: never[]) => Promise<unknown>> = Awaited<
	ReturnType<F>
>

export type ContractChecks = [
	/** Every platform the API reads has a page in Help, and so has every notice's. */
	Expect<PlatformName | PartialHistory extends IntegrationSlug ? true : false>,
	Expect<Same<api.PartialHistory, PartialHistory>>,
	// Sign-in and the account
	Expect<Same<api.Account, C.AccountView>>,
	Expect<Same<api.Account, C.ContractResponse<typeof C.getAccountContract>>>,
	Expect<
		Same<
			Result<typeof api.requestSignInCode>,
			C.ContractResponse<typeof C.requestSignInCodeContract>
		>
	>,
	Expect<
		Same<
			api.SignInCodeRequest,
			C.ContractBody<typeof C.requestSignInCodeContract>
		>
	>,
	Expect<
		Same<
			Result<typeof api.verifySignInCode>,
			C.ContractResponse<typeof C.verifySignInCodeContract>
		>
	>,
	Expect<
		Same<
			api.SignInVerification,
			C.ContractBody<typeof C.verifySignInCodeContract>
		>
	>,
	Expect<
		Same<
			Result<typeof api.signOut>,
			C.ContractResponse<typeof C.signOutContract>
		>
	>,
	Expect<
		Same<
			Result<typeof api.deleteAccount>,
			C.ContractResponse<typeof C.deleteAccountContract>
		>
	>,
	Expect<
		Same<api.AccountDeletion, C.ContractBody<typeof C.deleteAccountContract>>
	>,
	// Importing Subscriptions
	Expect<
		Same<
			Result<typeof api.previewImport>,
			Ok<C.ContractResponse<typeof C.previewImportContract>>
		>
	>,
	Expect<Same<api.ImportRun, C.ImportRunView>>,
	Expect<
		Same<
			{ run: Result<typeof api.getImport> },
			Ok<C.ContractResponse<typeof C.getImportContract>>
		>
	>,
	// Subscriptions
	Expect<
		Same<
			{ feeds: api.TimelineFeed[] },
			Ok<C.ContractResponse<typeof C.getTimelineContract>>
		>
	>,
	Expect<
		Same<
			Result<typeof api.previewFeed>,
			Ok<C.ContractResponse<typeof C.previewFeedContract>>
		>
	>,
	Expect<
		Same<api.SourceLinkRequest, C.ContractBody<typeof C.previewFeedContract>>
	>,
	Expect<
		Same<
			Result<typeof api.subscribeToSource>,
			Ok<C.ContractResponse<typeof C.subscribeContract>>
		>
	>,
	Expect<
		Same<api.SourceLinkRequest, C.ContractBody<typeof C.subscribeContract>>
	>,
	Expect<
		Same<
			Result<typeof api.unsubscribeFromSource>,
			Ok<C.ContractResponse<typeof C.unsubscribeContract>>
		>
	>,
	Expect<
		Same<api.SourceLinkRequest, C.ContractQuery<typeof C.unsubscribeContract>>
	>,
	// `refreshFeed` answers `unknown`: nothing in the client reads the response.
	Expect<
		Same<api.SourceLinkRequest, C.ContractBody<typeof C.refreshFeedContract>>
	>,
	// A Post's state
	Expect<
		Same<
			Result<typeof api.setPostRead>,
			Ok<C.ContractResponse<typeof C.setPostReadContract>>
		>
	>,
	Expect<
		Same<
			Result<typeof api.toggleRead>,
			Ok<C.ContractResponse<typeof C.setPostReadContract>>
		>
	>,
	Expect<
		Same<api.PostReadChange, C.ContractBody<typeof C.setPostReadContract>>
	>,
	Expect<
		Same<
			{ unread: string[] },
			Ok<C.ContractResponse<typeof C.unreadAmongContract>>
		>
	>,
	Expect<
		Same<api.UnreadAmongRequest, C.ContractBody<typeof C.unreadAmongContract>>
	>,
	Expect<
		Same<
			Result<typeof api.toggleCollection>,
			Ok<C.ContractResponse<typeof C.toggleCollectionContract>>
		>
	>,
	Expect<
		Same<
			api.CollectionToggle,
			C.ContractBody<typeof C.toggleCollectionContract>
		>
	>,
	// Settings, Post lists, Topics, notifications and Digests
	Expect<Same<api.NotificationSettings, C.NotificationSettingsView>>,
	Expect<Same<api.DigestSettings, C.DigestSettings>>,
	Expect<Same<api.SubscriptionNotify, C.SubscriptionNotifyView>>,
	Expect<Same<api.PushDeviceView, C.PushDeviceView>>,
	Expect<
		Same<
			api.PushDevices,
			Ok<C.ContractResponse<typeof C.listPushDevicesContract>>
		>
	>,
	Expect<
		Same<
			api.PushRegistration,
			C.ContractBody<typeof C.registerPushDeviceContract>
		>
	>,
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
			{ article: api.ArticleAnswer },
			Ok<C.ContractResponse<typeof C.askForArticleContract>>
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
			{ userId: string } & Omit<
				api.PostListQuery,
				'unread' | 'muted' | 'length' | 'progress'
			> & {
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
	// Mute rules and Hide Shorts
	Expect<Same<api.MuteRule, C.MuteRuleView>>,
	Expect<
		Same<
			Result<typeof api.createMuteRule>,
			Ok<C.ContractResponse<typeof C.createMuteRuleContract>>
		>
	>,
	Expect<
		Same<
			Parameters<typeof api.createMuteRule>[0],
			C.ContractBody<typeof C.createMuteRuleContract>
		>
	>,
	Expect<
		Same<
			Parameters<typeof api.editMuteRule>[1],
			C.ContractBody<typeof C.editMuteRuleContract>
		>
	>,
	Expect<
		Same<
			Result<typeof api.deleteMuteRule>,
			Ok<C.ContractResponse<typeof C.deleteMuteRuleContract>>
		>
	>,
	Expect<Same<{ postId: string }, C.ContractBody<typeof C.unmutePostContract>>>,
	Expect<
		Same<
			Result<typeof api.setHideShorts>,
			Ok<C.ContractResponse<typeof C.hideShortsContract>>
		>
	>,
	Expect<
		Same<
			{ rssLink: string; hide: boolean },
			C.ContractBody<typeof C.hideShortsContract>
		>
	>,
	// Global search
	Expect<Same<api.SearchRequest, C.ContractBody<typeof C.searchPostsContract>>>,
	Expect<
		Same<
			api.SearchResultPage,
			Ok<C.ContractResponse<typeof C.searchPostsContract>>
		>
	>,
	Expect<
		Same<
			{ text: boolean },
			C.ContractBody<typeof C.updateSearchSettingsContract>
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
			{
				rssLink: string
				notify?: boolean
				email?: boolean
				push?: boolean
			},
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
			api.UnreadNotificationCount,
			Ok<C.ContractResponse<typeof C.getUnreadNotificationCountContract>>
		>
	>,
	Expect<
		Same<
			{ notificationId: string; readAt: string } & api.UnreadNotificationCount,
			Ok<C.ContractResponse<typeof C.markNotificationReadContract>>
		>
	>,
	Expect<
		Same<
			{ marked: number } & Partial<api.UnreadNotificationCount>,
			Ok<C.ContractResponse<typeof C.markAllNotificationsReadContract>>
		>
	>,
	Expect<
		Same<
			{ marked: number } & api.UnreadNotificationCount,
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
