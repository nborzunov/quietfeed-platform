/** English interface catalog. Add future languages with the same message keys. */
export const locale = 'en-GB' as const
export const languages = [{ code: 'en', label: 'English' }] as const
/** "A", "A and B", "A, B and C": Source names in a sentence. */
const listOf = (items: string[]) =>
	new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(
		items,
	)

export const messages = {
	/** Toasts: what an action did, or what failed (DESIGN.md → Toasts). */
	toast: {
		/** The toast stack's accessible name. */
		region: 'Messages',
		subscribed: (name: string) => `Subscribed to ${name}`,
		unsubscribed: (name: string) => `Unsubscribed from ${name}`,
		refreshed: (name: string) => `${name} is up to date`,
		topicDeleted: (name: string) => `Deleted the Topic “${name}”`,
		topicMoved: (name: string, place: string) => `Moved ${name} to ${place}`,
		structureSaved: 'Topics saved',
		settingsSaved: 'Changes saved',
		shortcutsReset: 'Every shortcut is back to its default',
		notifyAllOff: 'Notify is off for every Subscription',
		notificationsRead: 'All Notifications marked as read',
	},
	/** First run: from an empty library to the first opened Post (`lib/onboarding/state.ts`). */
	onboarding: {
		title: 'Start with one Source you already follow',
		description:
			'A YouTube channel, a Spotify show, a Bluesky or Mastodon account, or an RSS feed. You can add more whenever you like.',
		suggestedLabel: 'No link at hand? Try one of these:',
		/** The suggested Sources' own names (`onboarding/suggested.ts`). */
		suggestedNames: {
			posts: 'Quanta Magazine',
			video: 'Veritasium',
			podcast: '99% Invisible',
		},
		gettingStarted: 'Getting started',
		choosePostTitle: 'Choose a Post to start',
		choosePostDescription: 'New ones arrive unread, here and in New posts.',
		newPostsDescription:
			'Posts already in your Subscriptions start read. New ones show up here, unread.',
		openSubscription: (name: string) => `Open ${name}`,
		addAnotherSource: 'Add another Source',
	},
	/**
	 * The docs (`/help`). Keep them true: a change to one of these features
	 * updates its guide in the same pull request.
	 */
	help: {
		title: 'Help',
		backToReader: 'Back to the reader',
		backToHelp: 'Back to Help',
		yourShortcuts: 'Your shortcuts',
		shortcutsNeedKeyboard:
			'Open this page on a device with a keyboard and a mouse or trackpad to see your keys.',
		guides: {
			'getting-started': {
				title: 'Getting started',
				summary: 'Add your first Source and open a Post from it.',
				sections: [
					{
						heading: 'Add your first Subscription',
						steps: [
							'Choose Add a subscription: the plus in the navigation, or More on a phone.',
							'Paste a link to a YouTube channel, a Spotify show, a Bluesky or Mastodon account, or an RSS feed. The Source shows up under it. If you type the link, choose Continue.',
							'Choose Subscribe.',
						],
						paragraphs: [
							'A Source is what you follow. Following it gives you a Subscription, and each article, video or episode in it is a Post.',
						],
					},
					{
						heading: 'Open your first Post',
						paragraphs: [
							'After you subscribe, the Subscription’s own list opens. Choose any Post to read, watch or listen to it.',
							'If the Source has no Posts yet, they show up in that list once it publishes them. You can add another Source in the meantime.',
						],
					},
					{
						heading: 'Find new Posts later',
						paragraphs: [
							'Posts published before you subscribed start read. You’ll find them in the Subscription’s list, not in New posts.',
							'New posts is the first list you see. It collects the unread Posts from all your Subscriptions, so an empty list means you’re caught up.',
							'An article becomes read when you leave it. A video or episode becomes read when you’ve nearly finished it.',
						],
					},
				],
				action: 'Add a subscription',
			},
			'favorites-and-later': {
				title: 'Favorites and Later',
				summary: 'Keep the Posts you love, and the ones you haven’t got to.',
				sections: [
					{
						heading: 'Favorites',
						paragraphs: [
							'Mark a Post you love with the heart. You’ll find the button on the open Post, and Add to Favorites in the Post’s options menu in any list.',
							'Favorites in the navigation lists them all.',
						],
					},
					{
						heading: 'Later',
						paragraphs: [
							'Save a Post for another time with the clock, or with Save for Later in its options menu.',
							'Later in the navigation lists them. Opening or reading a Post doesn’t take it off the list; choose Remove from Later when you’re done with it.',
						],
					},
					{
						heading: 'Good to know',
						paragraphs: [
							'A Post can be in both. Your Favorites and Later stay when you unsubscribe from a Source.',
						],
					},
				],
			},
			topics: {
				title: 'Topics',
				summary: 'Group Subscriptions, and read a group as one list.',
				sections: [
					{
						heading: 'Create a Topic',
						steps: [
							'Open a Subscription’s options menu in the Subscriptions list.',
							'Choose Move to…, then New Topic…',
							'Type a name.',
						],
						paragraphs: [
							'A Subscription can be in one Topic, and Topics can hold other Topics. To move something, use Move to… again or drag it.',
						],
					},
					{
						heading: 'Read a Topic',
						paragraphs: [
							'Choose a Topic’s name to see the Posts of every Subscription under it, read ones included. The number beside it counts the unread ones.',
						],
					},
					{
						heading: 'Reorganize everything',
						paragraphs: [
							'Organize Subscriptions… in the Subscriptions sort menu shows all your Topics at once. Nothing changes until you choose Save.',
							'Deleting a Topic moves what’s inside it up one level. You stay subscribed to every Source.',
						],
					},
				],
			},
			notify: {
				title: 'Notify',
				summary: 'Hear about new Posts from the Subscriptions you pick.',
				sections: [
					{
						heading: 'Turn it on for a Subscription',
						steps: [
							'Open the Subscription.',
							'Choose the bell above its Posts.',
							'Turn on Notify me about new Posts, and choose if you want an email too.',
						],
						paragraphs: [
							'Notify is off until you turn it on. Posts published before you subscribed never notify you.',
						],
					},
					{
						heading: 'Read your Notifications',
						paragraphs: [
							'They’re behind the bell in the navigation, or at the top of the Subscriptions list on a phone. When a Source publishes more than three Posts at once, you get one Notification for all of them.',
						],
					},
					{
						heading: 'Change it for every Subscription',
						paragraphs: [
							'Settings → Notifications lists all your Subscriptions. Turning off Email me there pauses every email and keeps your choices.',
						],
					},
				],
				action: 'Notification settings',
			},
			digests: {
				title: 'Digests',
				summary: 'Get your new Posts as one daily or weekly list.',
				sections: [
					{
						heading: 'Turn on your Digest',
						steps: [
							'Open Settings → Notifications.',
							'Turn on Send me a Digest.',
							'Choose how often and at what time, and if you want it by email.',
							'Choose Save changes.',
						],
						paragraphs: [
							'It arrives at that time in your time zone, which you can change in Settings → General.',
						],
					},
					{
						heading: 'What’s in it',
						paragraphs: [
							'Every new Post from your Subscriptions since the last Digest, whether you’ve read it or not. If there’s nothing new, there’s no Digest.',
						],
					},
					{
						heading: 'Find older Digests',
						paragraphs: [
							'You get a Notification when a Digest is ready. Digest history, in the same settings, keeps every one.',
						],
					},
				],
				action: 'Digest settings',
			},
			shortcuts: {
				title: 'Keyboard shortcuts',
				summary: 'Move through the reader without the mouse.',
				sections: [
					{
						heading: 'Use them',
						paragraphs: [
							'Shortcuts work whenever you aren’t typing in a field. When two keys are joined by “then”, press them one after the other.',
							'Tooltips show the key for each action, and Keyboard shortcuts in the account menu lists them all.',
						],
					},
					{
						heading: 'Change them',
						paragraphs: [
							'In Settings → Shortcuts, choose a key and press the new one. A few actions have no key until you give them one.',
						],
					},
				],
				action: 'Change shortcuts',
			},
		},
	},
	settings: 'Settings',
	shortcuts: {
		title: 'Keyboard shortcuts',
		/** Settings tab name. */
		tab: 'Shortcuts',
		listDescription: 'Change them in Settings → Shortcuts.',
		close: 'Close keyboard shortcuts',
		groups: {
			move: 'Move around',
			topics: 'Topics',
			posts: 'Posts',
			playback: 'Playback',
			help: 'Help',
		},
		/** One name per catalog action (`api/src/domain/shortcuts/shortcutCatalog.ts`). */
		actions: {
			'go.newPosts': 'Go to New posts',
			'go.favorites': 'Go to Favorites',
			'go.later': 'Go to Later',
			'go.digests': 'Go to Digests',
			'go.notifications': 'Go to Notifications',
			'go.settings': 'Go to Settings',
			'subscription.next': 'Next Subscription',
			'subscription.previous': 'Previous Subscription',
			'post.next': 'Next Post',
			'post.previous': 'Previous Post',
			'post.close': 'Close the Post',
			'kind.all': 'Show all Kinds',
			'kind.posts': 'Show Posts',
			'kind.video': 'Show Videos',
			'kind.podcast': 'Show Podcasts',
			'search.focus': 'Search',
			'post.toggleRead': 'Read or unread',
			'post.favorite': 'Favorite',
			'post.later': 'Later',
			'post.openOriginal': 'Open the original',
			'list.markAllRead': 'Mark all as read',
			'list.undo': 'Undo Mark all as read',
			'subscription.refresh': 'Refresh',
			'source.add': 'Add a Subscription',
			'help.shortcuts': 'Keyboard shortcuts',
			'playback.toggle': 'Play or pause',
			'playback.back': 'Back 10 seconds',
			'playback.forward': 'Forward 10 seconds',
			'topics.toggle': 'Expand or collapse the Topic',
			'topics.show': 'Show Topics',
			'topics.organize': 'Organize Topics',
		},
		/** The Kind tabs as one row of the shortcut list, keyed "1 to 4". */
		kindTabs: 'Kind tabs',
		keys: {
			ctrl: 'Ctrl',
			alt: 'Alt',
			shift: 'Shift',
			meta: 'Meta',
			escape: 'Esc',
			enter: 'Enter',
			tab: 'Tab',
			space: 'Space',
			backspace: 'Backspace',
			delete: 'Delete',
			insert: 'Insert',
			home: 'Home',
			end: 'End',
			pageup: 'Page Up',
			pagedown: 'Page Down',
			arrowup: '↑',
			arrowdown: '↓',
			arrowleft: '←',
			arrowright: '→',
		},
		/** Between the keys of a sequence shown as keycaps ("g then n"). */
		then: 'then',
		/** Between the first and last key of a range shown as keycaps ("1 to 4"). */
		to: 'to',
		chord: (keys: readonly string[]) => keys.join(' + '),
		sequence: (first: string, second: string) => `${first} then ${second}`,
		range: (first: string, last: string) => `${first} to ${last}`,
		noKey: 'No key',
		recording: 'Press a key…',
		recordingCancel: 'Esc cancels',
		/** The binding button's accessible name. */
		changeKey: (action: string, key: string) =>
			`${action}: ${key}. Change the key`,
		changed: (defaultKey: string) => `Changed · default ${defaultKey}`,
		resetTo: (defaultKey: string) => `Reset to ${defaultKey}`,
		/** For actions that have no key by default. */
		changedFromNone: 'Changed · no key by default',
		/** The hint shown after the first key of a sequence ("g"), before the second. */
		sequenceHintLabel: 'Then press',
		removeKey: 'Remove the key',
		removeKeyAction: (action: string) => `Remove the key for ${action}`,
		resetAction: (action: string, defaultKey: string) =>
			`Reset ${action} to ${defaultKey}`,
		conflict: (key: string, action: string) =>
			`${key} is used by ${action}. Choose another key.`,
		reserved: (key: string) =>
			`${key} is kept for moving around the reader. Choose another key.`,
		invalid: 'This key can’t be used. Choose another key.',
		resetAll: 'Reset all shortcuts',
		resetAllButton: 'Reset all',
		resetAllTitle: 'Reset all shortcuts?',
		resetAllDescription: (count: number) =>
			count === 1
				? 'Every action goes back to its default key. The key you changed is lost.'
				: `Every action goes back to its default key. The ${count} keys you changed are lost.`,
		keepShortcuts: 'Keep my shortcuts',
		resetting: 'Resetting…',
	},
	topics: {
		organizedList: 'Organized list',
		topicUnavailable: 'Topic unavailable',
		/** The Topics didn't load: the column lists Subscriptions without them. */
		loadFailed: (reason: string) =>
			`Your Topics couldn’t be loaded, so organizing is paused. ${reason}`,
		organizedNeedsTopics: 'Turn on Show Topics to use it',
		showTopics: 'Show Topics',
		/** The Subscriptions sort menu's item that opens the structure dialog. */
		organizeItem: 'Organize Subscriptions…',
		expand: (name: string) => `Expand ${name}`,
		collapse: (name: string) => `Collapse ${name}`,
		/** A Topic row's link: name and unread total. */
		openTopic: (name: string, unread: number) =>
			unread > 0
				? `Open the Topic ${name}, ${unread} unread`
				: `Open the Topic ${name}`,
		/** A Topic path in the flat list ("Tech › Programming"). */
		path: (names: readonly string[]) => names.join(' › '),
		inTopic: (path: string) => `in ${path}`,
		actionsFor: (name: string) => `Topic actions for ${name}`,
		newTopic: 'New Topic',
		newTopicInside: 'New Topic inside',
		newTopicEllipsis: 'New Topic…',
		rename: 'Rename',
		moveTo: 'Move to…',
		moveUp: 'Move up',
		moveDown: 'Move down',
		noTopic: 'No Topic',
		topLevel: 'Top level',
		editStructure: 'Edit structure…',
		deleteTopic: 'Delete Topic',
		delete: 'Delete',
		topicName: 'Topic name',
		newTopicName: 'New Topic name',
		keepTopic: 'Keep Topic',
		deleteTitle: (name: string) => `Delete the Topic “${name}”?`,
		deleteDescription: (topics: number, subscriptions: number) => {
			const parts = [
				topics > 0 ? `${topics} ${topics === 1 ? 'Topic' : 'Topics'}` : '',
				subscriptions > 0
					? `${subscriptions} ${subscriptions === 1 ? 'Subscription' : 'Subscriptions'}`
					: '',
			].filter(Boolean)
			const moves =
				parts.length > 0
					? `Its ${parts.join(' and ')} move${topics + subscriptions === 1 ? 's' : ''} up one level. `
					: ''
			return `${moves}You stay subscribed to every Source. You can’t undo this.`
		},
		topicHasNoPostsYet: 'Posts from this Topic’s Subscriptions show up here.',
		topicPostCount: (count: number) =>
			`${count} unread ${count === 1 ? 'Post' : 'Posts'}`,
		structureTitle: 'Organize Subscriptions',
		structureDescription:
			'Drag to move, or use a row’s menu. Changes apply when you save.',
		structureTree: 'Topics and Subscriptions',
		closeStructure: 'Close Organize Subscriptions',
		tagNew: 'New',
		tagRenamed: 'Renamed',
		tagMoved: 'Moved',
		toBeDeleted: 'To be deleted on Save',
		restore: 'Restore',
		restoreTopic: (name: string) => `Restore ${name}`,
		unsavedChanges: (count: number) =>
			`${count} unsaved ${count === 1 ? 'change' : 'changes'}`,
		noChanges: 'No changes yet',
		cancel: 'Cancel',
		save: 'Save',
		saving: 'Saving…',
		discardTitle: 'Discard unsaved changes?',
		discardDescription: 'Your changes to Topics and their order will be lost.',
		keepEditing: 'Keep editing',
		discardChanges: 'Discard changes',
		deleteOnSaveTitle: (count: number) =>
			`Delete ${count} ${count === 1 ? 'Topic' : 'Topics'}?`,
		deleteOnSaveDescription: (names: readonly string[]) => {
			const quoted = names.map((name) => `“${name}”`)
			const listed =
				quoted.length > 1
					? `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}`
					: (quoted[0] ?? '')
			return `Saving deletes ${listed}. What they contain moves up one level. You stay subscribed to every Source. You can’t undo this.`
		},
		deleteAndSave: 'Delete and save',
		emptyStructure: 'No Subscriptions or Topics yet.',
	},
	notify: {
		tab: 'Notifications',
		timezone: 'Time zone',
		timezoneDescription: 'Your Digest arrives at its time in this zone.',
		/** Section heading; its anchor stays `#channels` for email links. */
		channels: 'Email',
		emailChannel: 'Email me',
		emailChannelDescription:
			'Get notifications and Digests by email too. Turning this off pauses every email and keeps your choices.',
		turnOffAll: 'Turn off all Subscription notifications',
		turnOffAllDescription:
			'Stop notifications about new Posts from every Subscription. Your Digest keeps coming.',
		turnOffAllButton: 'Turn off all',
		/** Why Turn off all is disabled while the tab has unsaved changes. */
		turnOffAllUnsaved: 'Save or discard your changes first.',
		turnOffAllTitle: (count: number) =>
			`Turn off notifications for ${count} ${count === 1 ? 'Subscription' : 'Subscriptions'}?`,
		turnOffAllConfirmDescription:
			'You’ll stop hearing about their new Posts. This can’t be undone at once; turn each Subscription back on to get notifications again.',
		keepNotifications: 'Keep notifications',
		turningOff: 'Turning off…',
		digest: 'Digest',
		digestToggle: 'Send me a Digest',
		digestDescription:
			'A daily or weekly list of new Posts from your Subscriptions.',
		frequency: 'How often',
		daily: 'Daily',
		weekly: 'Weekly',
		weekday: 'Day of the week',
		time: 'Time',
		deliverTo: 'How to notify',
		inAppAlways: 'In the app (always)',
		emailOption: 'By email',
		digestEmail: 'Email me my Digest',
		emailOff: 'Emails are paused; your choices are kept.',
		turnOnInChannels: 'Resume emails',
		digestHistory: 'Digest history',
		weekdays: [
			'Monday',
			'Tuesday',
			'Wednesday',
			'Thursday',
			'Friday',
			'Saturday',
			'Sunday',
		],
		subscriptions: 'Subscriptions',
		subscriptionsDescription:
			'Get notified when these Subscriptions publish new Posts.',
		searchSubscriptions: 'Search Subscriptions by title',
		noSubscriptions:
			'Subscribe to a Source to get notified about its new Posts.',
		noMatches: 'No Subscription matches your search.',
		notifyFor: (title: string) => `Notify me about new Posts from ${title}`,
		emailFor: (title: string) => `Email me about new Posts from ${title}`,
		notifyCaption: 'Notify',
		emailCaption: 'Email',
		loading: 'Loading notification settings…',
		loadFailed: 'Your notification settings couldn’t load.',
		bellOn: (title: string) => `Notifications on for ${title}`,
		bellOff: (title: string) => `Notifications off for ${title}`,
		notifyMe: 'Notify me about new Posts',
		inAppLocked: 'In the app (always)',
		emailMe: 'By email',
		notificationsMenu: 'Notifications',
		popoverTitle: 'Notifications',
		notificationsOn: 'Notifications on',
	},
	/** Save and Discard on Settings tabs, and the unsaved-changes confirmation. */
	saveBar: {
		save: 'Save changes',
		saving: 'Saving…',
		saved: 'Changes saved',
		unsaved: 'You have unsaved changes',
		/** Every write of the Save failed. */
		failedAll: (detail: string) => `Your changes weren’t saved. ${detail}`,
		/** Some writes of the Save failed; the rest are saved. */
		failedSome: (detail: string) => `Some changes weren’t saved. ${detail}`,
		discard: 'Discard',
		leaveTitle: 'Discard unsaved changes?',
		leaveDescription:
			'You changed some settings but haven’t saved them. If you leave now, those changes are lost.',
		keepEditing: 'Keep editing',
		discardChanges: 'Discard changes',
	},
	notifyFeed: {
		title: 'Notifications',
		/** Bell button name; the count is appended when there are unread ones. */
		bell: (unread: number) =>
			unread > 0 ? `Notifications, ${unread} unread` : 'Notifications',
		openPanel: 'Open notifications',
		markAllRead: 'Mark all read',
		markAllTitle: (count: number) =>
			`Mark ${count} ${count === 1 ? 'Notification' : 'Notifications'} as read?`,
		markAllDescription: 'You can’t mark them unread again.',
		keepUnread: 'Keep them unread',
		settings: 'Notification settings',
		digestHistory: 'Digest history',
		backToSubscriptions: 'Back to Subscriptions',
		unread: 'Unread',
		loading: 'Loading notifications',
		markAllFailed: (reason: string) =>
			`Notifications weren’t marked read. ${reason}`,
		loadMore: 'Load more',
		loadingMore: 'Loading…',
		loadMoreFailed: 'Older notifications couldn’t load.',
		emptyTitle: 'No notifications yet',
		emptyDescription:
			'Turn on the bell for a Subscription to hear about its new Posts here. Your Digests appear here too.',
		newPost: (source: string) => `New Post in ${source}`,
		burst: (source: string, count: number) => `${source}: ${count} new Posts`,
		burstDescription: 'Open the unread Posts',
		digest: (frequency: 'daily' | 'weekly') =>
			frequency === 'daily' ? 'Your daily Digest' : 'Your weekly Digest',
		digestSummary: (count: number) =>
			`${count} new ${count === 1 ? 'Post' : 'Posts'} from your Subscriptions`,
		more: (count: number) => `+${count} more`,
	},
	accountMenu: 'Account menu',
	system: 'System',
	backToSubscriptions: 'Back to Subscriptions',
	general: 'General',
	appearance: 'Appearance',
	language: 'Language',
	colorTheme: 'Color theme',
	light: 'Light',
	dark: 'Dark',
	close: 'Close',
	linkToSubscribe: 'Link to subscribe',
	https: 'https://…',
	noPostsYet: 'No posts yet',
	subscriptionReadHistory:
		'On your first subscription, existing Posts start read; new Posts arrive unread. Resubscribing preserves your read history.',
	openOriginal: 'Open original',
	backToSubscriptionList: 'Back to subscriptions',
	backToPosts: 'Back to posts',
	newPosts: 'New posts',
	/** The New posts control's accessible name, with the unread total. */
	newPostsWithUnread: (count: number) => `New posts, ${count} unread`,
	unreadPostCount: (count: number) =>
		`${count} unread ${count === 1 ? 'Post' : 'Posts'}`,
	backToNewPosts: 'Back to New posts',
	markAllAsRead: 'Mark all as read',
	markingAllAsRead: 'Marking all as read…',
	postsMarkedRead: (count: number) =>
		`${count} ${count === 1 ? 'Post' : 'Posts'} marked as read`,
	/** Closing Add a subscription with a link typed. */
	discardLinkDescription: 'The link you entered will be lost.',
	undo: 'Undo',
	dismiss: 'Dismiss',
	allCaughtUp: 'You’re all caught up',
	allCaughtUpDescription: 'New Posts from your Subscriptions show up here.',
	loadingMorePosts: 'Loading more Posts',
	/** The end of a list whose Sources are still loading their older Posts. */
	loadingOlderPosts: 'Loading older posts…',
	/** The end of a Subscription's list whose older Posts kept failing to load. */
	olderPostsFailed: 'Couldn’t load older posts. Will try again tomorrow.',
	/** The end of a Topic's list: the Sources whose older Posts kept failing. */
	olderPostsFailedFrom: (sources: string[]) =>
		`Couldn’t load older posts from ${listOf(sources)}. Will try again tomorrow.`,
	olderPostsUnreachable:
		'Couldn’t load older posts, so we stopped trying. Refresh to try again.',
	/** The end of a Topic's list, where each Source has its own Refresh. */
	olderPostsUnreachableFrom: (sources: string[]) =>
		`Couldn’t load older posts from ${listOf(sources)}, so we stopped trying. Open the Subscription and refresh to try again.`,
	morePostsFailed: 'More Posts couldn’t load.',
	unfollowedSourceDescription:
		'You no longer follow this source. Subscribe to follow it again.',
	subscribe: 'Subscribe',
	noWrittenContent: 'No written content',
	mainNavigation: 'Main navigation',
	subscriptions: 'Subscriptions',
	favorites: 'Favorites',
	later: 'Later',
	addASubscription: 'Add a subscription',
	more: 'More',
	signOut: 'Sign out',
	filters: 'Filters',
	closeFilters: 'Close filters',
	unreadOnly: 'Unread only',
	favoritesOnly: 'Favorites only',
	source: 'Source',
	allSources: 'All sources',
	kind: 'Kind',
	allKinds: 'All kinds',
	posts: 'Posts',
	video: 'Video',
	podcast: 'Podcast',
	clearFilters: 'Clear filters',
	sortBy: 'Sort by',
	filterSubscriptionsByKind: 'Filter subscriptions by Kind',
	unsubscribe: 'Unsubscribe',
	unsubscribeConfirm: (name: string) => `Unsubscribe from ${name}?`,
	unsubscribeDescription:
		'This subscription will be removed from your list. You can add it again later. Favorites and Later stay available, and your read history is kept.',
	keepSubscription: 'Keep subscription',
	// Email unsubscribe page (/unsubscribe, opened from email links)
	emailUnsubscribePageTitle: 'Email preferences',
	emailUnsubscribeChecking: 'Checking your link…',
	emailUnsubscribeSourceQuestion: (title: string) =>
		`Stop emails from ${title}?`,
	emailUnsubscribeThisSourceQuestion: 'Stop emails from this Source?',
	emailUnsubscribeSourceDescription:
		'New Posts from this Source will still appear in your notifications. Your other emails stay as they are.',
	emailUnsubscribeStopEmails: 'Stop emails',
	emailUnsubscribeDigestQuestion: 'Stop Digest emails?',
	emailUnsubscribeDigestDescription:
		'Digests will still appear in the app. Your other emails stay as they are.',
	emailUnsubscribeStopDigestEmails: 'Stop Digest emails',
	emailUnsubscribeStopping: 'Stopping…',
	emailUnsubscribeSourceDone: 'Emails stopped',
	emailUnsubscribeSourceDoneDescription: (title: string) =>
		`You won’t get emails about new Posts from ${title}.`,
	emailUnsubscribeThisSourceDoneDescription:
		'You won’t get emails about new Posts from this Source.',
	emailUnsubscribeDigestDone: 'Digest emails stopped',
	emailUnsubscribeDigestDoneDescription:
		'You won’t get Digest emails. Digests still appear in the app.',
	emailUnsubscribeChangeLater: 'You can turn emails back on in Settings.',
	emailUnsubscribeInvalid: 'This link doesn’t work',
	emailUnsubscribeInvalidDescription:
		'It may be incomplete or no longer valid. You can choose which emails you get in Settings.',
	emailUnsubscribeManageNotifications: 'Manage notifications',
	skipToContent: 'Skip to content',
	mediaCrawler: 'Media Crawler',
	yourReadingSpace: 'Your reading space',
	everythingYouFollowInOneReader: 'Everything you follow, in one reader.',
	readerIntroduction:
		'Keep posts, videos and podcasts together. Pick a subscription, open its newest post and get back to what matters.',
	legal: {
		label: 'Legal',
		draft: 'Draft for owner review',
		privacy: {
			title: 'Privacy policy',
			sections: [
				{
					heading: 'Who is responsible',
					paragraphs: [
						'TODO: Add the data controller’s legal name, postal address and privacy contact email.',
					],
				},
				{
					heading: 'Your account and reading activity',
					paragraphs: [
						'We use your email address to create your account and send sign-in codes. We store sign-in challenge records and use a session cookie to keep you signed in. Your browser also stores preferences such as your theme.',
						'We store your Subscriptions and Topics, what you have read, your Favorites, Later list, and playback progress. We also store your settings, Notifications and Digests, and delivery records for their emails. The service uses IP addresses to limit sign-in requests and help prevent abuse.',
						'TODO: Confirm the legal basis for each use of personal data and add the retention periods for security logs and expired sign-in records.',
					],
				},
				{
					heading: 'Providers and content',
					paragraphs: [
						'The app and its data are hosted on Railway in EU West. Resend receives your address and email contents to deliver sign-in codes, account deletion notices and optional Digests and Notifications.',
						'We fetch public Sources, save their Posts and archive some images. Your browser may request images from their original hosts or connect to YouTube and Spotify to load their players. Those providers can receive your IP address and handle those requests under their own privacy policies.',
						'TODO: Confirm Resend’s processing locations, retention and any safeguards for transfers outside the European Economic Area.',
					],
				},
				{
					heading: 'Export, deletion and your rights',
					paragraphs: [
						'Download your account data in Settings → Data or delete your account in Settings → Account. Account deletion removes your account and personal reading data from the live service. Shared Source content can remain. Backup copies, if present, expire on their backup schedule.',
						'You can also contact the controller about access, correction, deletion, portability, restriction or objection. You may lodge a complaint with a data protection authority.',
						'TODO: Confirm backup retention and add the relevant supervisory authority and its contact details.',
					],
				},
			],
		},
		terms: {
			title: 'Terms of service',
			sections: [
				{
					heading: 'Who operates Media Crawler',
					paragraphs: [
						'TODO: Add the operator’s legal name, postal address, contact email and the effective date.',
					],
				},
				{
					heading: 'Using the reader',
					paragraphs: [
						'Media Crawler lets you follow public RSS feeds, YouTube channels, Spotify shows, and Bluesky and Mastodon accounts. Keep your sign-in codes private and only use an email address you control.',
						'Use the service lawfully and respect the rights of publishers and other users. Do not misuse sign-in, interfere with the service or submit Sources you are not allowed to access.',
					],
				},
				{
					heading: 'Content and availability',
					paragraphs: [
						'Posts, images and embedded media come from third parties. The providers may change or remove their content, and feeds and playback may be interrupted. Rights in that content stay with the rights holders.',
						'You can stop using Media Crawler, export your data or delete your account in Settings.',
					],
				},
				{
					heading: 'Law and disputes',
					paragraphs: [
						'TODO: Choose the governing law and jurisdiction, accounting for mandatory consumer protections.',
					],
				},
			],
		},
	},
	signIn: 'Sign in',
	readerTagline: 'A quiet home for the things you want to read and hear.',
	supportedSubscriptions: 'Supported subscriptions',
	threeWaysToFollow: 'Three ways to follow',
	articlesAndRSSFeeds: 'Articles, RSS feeds, Bluesky and Mastodon',
	youTubeChannels: 'YouTube channels',
	spotifyShows: 'Spotify shows',
	loadingPosts: 'Loading posts',
	postUnavailable: 'Post unavailable',
	/** Digest pages (`/digests`, `/digests/[id]`) and the feed footer link. */
	digests: {
		history: 'Digest history',
		digest: 'Digest',
		daily: 'Daily Digest',
		weekly: 'Weekly Digest',
		unreadOf: (unread: number, total: number) => `${unread} of ${total} unread`,
		filterLabel: 'Show Posts',
		backToHistory: 'Back to Digest history',
		loadingHistory: 'Loading Digests…',
		loadingDigest: 'Loading Digest…',
		emptyTitle: 'No Digests yet',
		emptyDescription:
			'Turn on Digests to get a daily or weekly list of new Posts. Every Digest is kept here.',
		digestSettings: 'Digest settings',
		showOlder: 'Show older Digests',
		loadingOlder: 'Loading older Digests…',
		allReadTitle: 'All caught up',
		allReadDescription: 'Every Post in this Digest is read.',
		missingTitle: 'Digest unavailable',
		missingDescription:
			'This Digest isn’t available. It may belong to another account.',
		openDigest: (title: string, date: string, posts: string) =>
			`Open ${title}, ${date}, ${posts}`,
	},
	/**
	 * What a failed request means for the reader (see `lib/api-failure.ts`): what
	 * happened, then what to do. Never show the API's own message.
	 */
	errors: {
		offline: 'You’re offline. Check your connection, then try again.',
		unreachable:
			'Media Crawler can’t be reached right now. Check your connection, then try again.',
		unavailable:
			'Media Crawler is unavailable for a moment. Try again shortly.',
		server: 'Something went wrong on our side. Try again in a moment.',
		rateLimited: (wait: string) =>
			`You’ve done that many times in a short while. Try again ${wait}.`,
		sessionEnded: 'Your session has ended. Sign in again to keep reading.',
		forbidden:
			'This belongs to a different account. Sign in with that account to see it.',
		notFound: 'This isn’t available anymore. It may have been removed.',
		invalidRequest: 'That didn’t go through. Reload the page, then try again.',
		invalidLink: 'Enter a public link that starts with https:// or http://.',
		invalidYouTubeLink: 'Paste a link to a YouTube channel.',
		invalidSpotifyLink: 'Paste a link to a Spotify show.',
		notAFeed:
			'This link doesn’t lead to a feed. Try the Source’s RSS link instead.',
		youtubeUnreadable:
			'This YouTube channel couldn’t be read. Check the link, then try again.',
		spotifyUnreadable:
			'This Spotify show couldn’t be read. Check the link, then try again.',
		invalidProfileLink:
			'This link doesn’t lead to an account we can follow. Paste the link to its profile page.',
		profileUnreadable:
			'This account couldn’t be found. Check the link, then try again.',
		profilePrivate:
			'This account only shows its posts to signed-in people, so it can’t be followed here.',
		sourceUnavailable:
			'This Source isn’t responding right now. Try again later.',
		sourceRemoved:
			'This Source is no longer at its link. It may have moved or closed.',
		previewRequired: 'Check the link first, then subscribe.',
		alreadySubscribed: 'You already follow this Source.',
		notSubscribed:
			'You no longer follow this Source. Subscribe again to see its Posts.',
		postNotFound: 'This Post is no longer available. Reload to see the latest.',
		notificationNotFound: 'This notification is no longer available.',
		digestNotFound:
			'This Digest isn’t available. It may belong to another account.',
		listChanged: 'This list has changed. Try again to load the latest.',
		topicNotFound: 'This Topic no longer exists. Reload to see your Topics.',
		invalidTopic:
			'That change isn’t possible. A Topic needs a name and can’t go inside itself.',
		staleTopicStructure:
			'Your Topics changed while you were editing. Close this dialog and reload the page before organizing again.',
		invalidTimezone: 'Choose a time zone from the list.',
		invalidDigestSettings: 'Choose a day and time for your Digest.',
		invalidSettings:
			'Some of these settings aren’t valid. Check them, then save again.',
		invalidShortcut: 'This key can’t be used. Choose another key.',
		shortcutReserved:
			'This key is kept for moving around the reader. Choose another key.',
		shortcutConflict:
			'Another action already uses this key. Choose another key.',
		notConfirmed: 'Type your account email exactly as shown to confirm.',
		invalidUnsubscribeLink:
			'This link doesn’t work. You can choose which emails you get in Settings.',
		invalidEmail: 'Enter a valid email address, like name@example.com.',
		invalidCode:
			'That code didn’t work. Check the six digits, or ask for a new code.',
		codeTooSoon: (wait: string) =>
			`A code was just sent. You can ask for another ${wait}.`,
		emailNotSent: 'The sign-in email couldn’t be sent. Try again in a moment.',
		sourceUnreachable:
			'We couldn’t reach this Source for several days, so we stopped checking it. Refresh to try again.',
		refreshFailed:
			'The last check for new Posts didn’t work. We’ll keep trying.',
		waitMoment: 'in a moment',
		waitSeconds: (count: number) =>
			`in ${count} ${count === 1 ? 'second' : 'seconds'}`,
		waitMinutes: (count: number) =>
			`in about ${count} ${count === 1 ? 'minute' : 'minutes'}`,
		waitHours: (count: number) =>
			`in about ${count} ${count === 1 ? 'hour' : 'hours'}`,
		/** Global banner while the account can't be read; the shell retries on its own (backoff, focus, back online). */
		connectionOffline:
			'You’re offline. Your reader will reconnect when you’re back online.',
		connectionUnreachable:
			'Media Crawler can’t be reached right now. Your reading list will be back soon.',
		connectionUnavailable:
			'Media Crawler is unavailable for a moment. Your reading list will be back soon.',
		connectionRateLimited: (wait: string) =>
			`Media Crawler is busy right now. Your reader tries again ${wait}.`,
		connectionRefused:
			'Your account couldn’t be loaded right now. Your reader keeps trying.',
		/** The reader while the account can't be read yet: never the signed-out intro. */
		readerWaitingTitle: 'Your reader is on its way',
		readerWaitingDescription:
			'We keep trying, and your Subscriptions open as soon as Media Crawler answers.',
		/** Settings while the account can't be read yet: never the signed-out tabs. */
		settingsWaitingTitle: 'Your settings are on their way',
		settingsWaitingDescription:
			'We keep trying, and your settings open as soon as Media Crawler answers.',
		/** The error route (`+error.svelte`). */
		pageNotFoundTitle: 'Page not found',
		pageNotFoundDescription:
			'This page doesn’t exist or has moved. Your Subscriptions are one click away.',
		pageErrorTitle: 'This page didn’t open',
		pageErrorDescription:
			'Something went wrong while opening it. Try again, or go back to your Subscriptions.',
	},
	live: {
		/** Bar above the open Source's Posts; the Posts are not inserted until shown. */
		newPosts: (count: number) =>
			count === 1 ? '1 new Post' : `${count} new Posts`,
		show: 'Show',
		showNewPosts: (count: number) =>
			count === 1 ? 'Show 1 new Post' : `Show ${count} new Posts`,
		refreshing: 'Refreshing…',
		refreshingSource: 'Checking this Source for new Posts',
		/** Mobile More button when Notifications are unread. */
		more: (unread: number) =>
			unread > 0 ? `More, ${unread} unread notifications` : 'More',
		unreadNotifications: (unread: number) =>
			unread === 1 ? '1 unread notification' : `${unread} unread notifications`,
	},
	pageTitleSuffix: '· Media Crawler',
	signInDescription: 'We’ll email you a sign-in code. No password needed.',
	enterTheSixDigitCodeSentTo: 'Enter the six-digit code sent to',
	signedInAs: 'Signed in as',
	goToSubscriptions: 'Go to subscriptions',
	emailAddress: 'Email address',
	sixDigitCode: 'Six-digit code',
	changeEmail: 'Change email',
	resendCode: 'Resend code',
	sourceUnavailable: 'Source unavailable',
	chooseASourceToStartReading: 'Choose a Source to start reading',
	whatWouldYouLikeToCatchUpOn: 'What would you like to catch up on?',
	chooseSourceDescription:
		'Your Subscriptions are on the left. Choose one to browse its Posts, or open Favorites or Later.',
	addASourceToBrowseItsPostsVideosOrEpisodes:
		'Add a Source to browse its posts, videos, or episodes.',
	thisSourceIsNoLongerInYourSubscriptions:
		'This Source is no longer in your Subscriptions.',
	newestPosts: 'Newest posts',
	oldestPosts: 'Oldest posts',
	titleAZ: 'Title A\u2013Z',
	titleZA: 'Title Z\u2013A',
	mostUnread: 'Most unread',
	fewestUnread: 'Fewest unread',
	newestSubscriptions: 'Newest subscriptions',
	oldestSubscriptions: 'Oldest subscriptions',
	recentlyFavorited: 'Recently favorited',
	firstFavorited: 'First favorited',
	newestAdded: 'Newest added',
	oldestAdded: 'Oldest added',
	notRefreshedYet: 'Not refreshed yet',
	aNewCodeIsOnItsWay: 'A new code is on its way.',
	searchSubscriptions: 'Search subscriptions',
	searchSourceTitles: 'Search source titles',
	searchPostTitles: 'Search post titles',
	filterSources: 'Filter sources',
	filterPosts: 'Filter posts',
	filterSubscriptions: 'Filter subscriptions',
	sortSources: 'Sort sources',
	sortPosts: 'Sort posts',
	searchPosts: 'Search posts',
	untitledPost: 'Untitled post',
	removeFromFavorites: 'Remove from Favorites',
	addToFavorites: 'Add to Favorites',
	savedForLater: 'Saved for Later',
	savedForLaterDescription: 'Saved for Later.',
	/** A video or podcast row's progress: whole minutes left, at least one. */
	minutesLeft: (minutes: number) => `${minutes} min left`,
	/** The same, in the row's description for screen readers. */
	minutesLeftDescription: (minutes: number) => `${minutes} min left.`,
	/** Under the player, beside the arrow keys: how far they move. */
	playerKeys: 'Player keys',
	playerKeysTip: (
		toggle: string,
		back: string,
		forward: string,
		seconds: number,
	) =>
		`${toggle}: play or pause. ${back} and ${forward}: back or forward ${seconds} seconds`,
	removeFromLater: 'Remove from Later',
	saveForLater: 'Save for Later',
	markUnread: 'Mark unread',
	markRead: 'Mark read',
	youNoLongerFollowThisSource: 'You no longer follow this source',
	thisSourceDidNotProvideWrittenContent:
		'This Source did not provide written content.',
	retry: 'Try again',
	noMatchingPosts: 'No matching posts',
	noFavoritesYet: 'No Favorites yet',
	nothingSavedForLater: 'Nothing saved for Later',
	noPostsMatchThisViewTryClearingYourSearchOrFilters:
		'No posts match this view. Try clearing your search or filters.',
	addAPostToFavoritesFromItsOptionsMenu:
		'Add a post to Favorites from its options menu.',
	saveAPostForLaterFromItsOptionsMenu:
		'Save a post for Later from its options menu.',
	thisSubscriptionHasNoPostsYet:
		'New Posts show up here when this Source publishes them.',
	read: 'Read',
	unread: 'Unread',
	inFavorites: 'In Favorites.',
	/** Tooltips on the small marks of a Post row. */
	inFavoritesMark: 'In Favorites',
	/** The Post pane of a wide screen before a Post is open. */
	choosePostTitle: 'Pick a Post to read',
	choosePostDescription: 'It opens here, beside the list.',
	inLaterMark: 'Saved for Later',
	noMatchingSubscriptions: 'No matching subscriptions',
	tryAnotherSearchOrClearYourFilters:
		'Try another search or clear your filters.',
	addAYouTubeChannelASpotifyShowOrAnRSSLink:
		'Add a YouTube channel, a Spotify show, a Bluesky or Mastodon account, or an RSS link.',
	all: 'All',
	noSubscriptionsYet: 'No subscriptions yet',
	noPostSubscriptions: 'No post subscriptions',
	noVideoSubscriptions: 'No video subscriptions',
	noPodcastSubscriptions: 'No podcast subscriptions',
	subscriptionActions: 'Subscription actions',
	signingOut: 'Signing out\u2026',
	checkingLink: 'Checking link\u2026',
	foundSource: (name: string) =>
		`Found ${name}. Choose Subscribe to follow it.`,
	subscribing: 'Subscribing\u2026',
	checkYourEmail: 'Check your email',
	sendingCode: 'Sending code\u2026',
	sendSignInCode: 'Send sign-in code',
	signingIn: 'Signing in\u2026',
	never: 'never',
	justNow: 'just now',
	checkForNewPosts: 'Check for new posts',
	refresh: 'Refresh',
	continue: 'Continue',
	episode: 'Episode',
	minutesAgo: (count: number) => `${count} min ago`,
	hoursAgo: (count: number) => `${count} hr ago`,
	postCount: (count: number) => `${count} ${count === 1 ? 'post' : 'posts'}`,
	subscriptionCount: (count: number) =>
		`${count} ${count === 1 ? 'subscription' : 'subscriptions'}`,
	openSubscription: (kind: string, title: string) =>
		`Open ${kind} subscription: ${title}`,
	unreadCount: (label: string, count: number) => `${label}, ${count} unread`,
	filteredCount: (count: number, total: string) => `${count} of ${total}`,
	openPost: (title: string) => `Open post: ${title}`,
	postActions: 'Post actions',
	postOptions: (title: string) => `Post options: ${title}`,
	availableAt: (date: string) => `Available ${date}`,
	refreshIn: (minutes: number) => `Refresh in ${minutes} min`,
	/** The Refresh tooltip: what it does or when it is available, then when the list was last read. */
	updatedWhen: (relative: string, exact: string) =>
		`Updated ${relative} (${exact})`,
	withUpdated: (first: string, updated: string) => `${first}. ${updated}`,
	missingPostDescription:
		'This post is not in the source. Go back to the Post list to choose another.',
	sort: 'Sort',
	subscriptionPreviewEmptyDescription:
		'No posts found for this subscription yet. You can still subscribe and receive new Posts.',
	subscriptionLinkHelp:
		'Paste a link to a YouTube channel, a Spotify show, a Bluesky or Mastodon account, or an RSS feed.',
	unsubscribeSource: (title: string) => `Unsubscribe from ${title}`,
	subscriptionActionsFor: (title: string) =>
		`Subscription actions for ${title}`,
	favorited: 'Favorited',
	favorite: 'Favorite',
	thisSubscription: 'this subscription',
	noWrittenContentRecovery:
		'This post has no written content. Use Open original to view it on the Source\u2019s website.',
	retrying: 'Retrying…',
	data: 'Data',
	account: 'Account',
	exportSubscriptions: 'Export subscriptions',
	exportSubscriptionsDescription: 'For importing into another reader.',
	downloadOpml: 'Download OPML',
	exportAllData: 'Export all your data',
	exportAllDataDescription: 'Everything we store for your account.',
	downloadJson: 'Download JSON',
	downloading: 'Downloading…',
	email: 'Email',
	deleteAccount: 'Delete account',
	deleteAccountRowDescription: 'Permanently erase your account and data.',
	deleteAccountQuestion: 'Delete your account?',
	deleteAccountDescription:
		'This permanently deletes your account, subscriptions, reading history, Favorites and Later. It cannot be undone.',
	typeEmailToConfirm: (email: string) => `Type ${email} to confirm`,
	keepAccount: 'Keep account',
	deletePermanently: 'Delete permanently',
	deleting: 'Deleting…',
	unreadPosts: (count: number) => `${count} unread`,
} as const
