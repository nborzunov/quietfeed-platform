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
		imported: ({
			subscribed,
			failed,
		}: {
			subscribed: number
			failed: number
		}) =>
			`Import finished: ${subscribed} subscribed${failed > 0 ? `, ${failed} failed` : ''}`,
		shortcutsReset: 'Shortcuts reset',
		notifyAllOff: 'Subscription notifications turned off',
		notificationsRead: 'All Notifications marked as read',
		ruleCreated: (phrase: string, count: number) =>
			count === 0
				? `Muting “${phrase}” from now on`
				: `Muting “${phrase}”: ${count} unread ${count === 1 ? 'Post' : 'Posts'} muted`,
		ruleDeleted: (phrase: string, count: number) =>
			count === 0
				? `Deleted the rule “${phrase}”`
				: `Deleted the rule “${phrase}”: ${count} ${count === 1 ? 'Post is' : 'Posts are'} back as read`,
		postUnmuted: 'Unmuted. The Post is back as read.',
		shortsHidden: (name: string, count: number) =>
			`Hiding Shorts in ${name}${count > 0 ? `: ${count} unread muted` : ''}`,
		shortsShown: (name: string) => `Showing Shorts in ${name}`,
	},
	/** Mute rules and Hide Shorts (`lib/muting/state.ts`). */
	muting: {
		tab: 'Muting',
		description:
			'A Mute rule is a word or phrase. New Posts with it aren’t unread, don’t notify you and stay out of Digests.',
		newRule: 'New rule',
		noRules: 'No rules yet.',
		newTitle: 'New Mute rule',
		editTitle: 'Edit Mute rule',
		newDescription:
			'Mutes matching new Posts, and the unread ones you have now.',
		editDescription: 'Changes apply to new Posts only.',
		phrase: 'Word or phrase',
		phraseHint: 'Matches whole words, in any letter case.',
		field: 'Look in',
		fields: { title: 'Title only', titleAndText: 'Title and text' },
		duration: 'For how long',
		durations: { '7d': '7 days', '30d': '30 days', forever: 'Forever' },
		until: (day: string) => `Until ${day}`,
		expiredOn: (day: string) => `Expired ${day}`,
		scope: 'Where',
		allSubscriptions: 'All Subscriptions',
		topicsGroup: 'Topics',
		inTopic: (name: string) => `Topic ${name}`,
		deletedTopic: 'A deleted Topic',
		cancel: 'Cancel',
		addRule: 'Mute',
		saveRule: 'Save rule',
		saving: 'Saving…',
		discard: 'Your rule isn’t saved yet.',
		quoted: (phrase: string) => `“${phrase}”`,
		summary: (parts: string[]) => parts.join(' · '),
		mutedCount: (count: number) =>
			`${count} ${count === 1 ? 'Post' : 'Posts'} muted`,
		actionsFor: (phrase: string) => `Options for “${phrase}”`,
		edit: 'Edit',
		deleteRule: 'Delete rule',
		deleteConfirm: (phrase: string) => `Delete the rule “${phrase}”?`,
		deleteDescription: (count: number) =>
			count === 0
				? 'New Posts with it will show as usual.'
				: `${count === 1 ? 'The Post it muted comes' : `The ${count} Posts it muted come`} back as read. New Posts with it will show as usual.`,
		keepRule: 'Keep rule',
		likeThis: 'Mute posts like this…',
		unmute: 'Unmute',
		mutedBy: (phrase: string) => `Muted by “${phrase}”`,
		short: 'Short',
		showMuted: 'Show muted',
		hideShorts: 'Hide Shorts',
		allMuted: 'Every Post here is muted',
		allMutedDescription: 'Turn on Show muted in Filters to see them.',
	},
	/** First run: from an empty library to the first opened Post (`lib/onboarding/state.ts`). */
	onboarding: {
		title: 'Start with one Source you already follow',
		description:
			'A channel, show, artist or account on YouTube, Vimeo, Twitch, Spotify, Apple Podcasts, SoundCloud, Bandcamp, Bluesky, Mastodon, Medium or Telegram, or an RSS feed.',
		suggestedLabel: 'Try one of these:',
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
		/** One page per platform (`/help/integrations`): what it allows, and its limits. */
		integrations: {
			title: 'Integrations',
			summary: 'What you can follow on each platform, and the limits.',
			back: 'Back to Integrations',
			about: (platform: string) => `More about ${platform}`,
			unreachable:
				'If a Source fails for about three days, we stop checking it. Choose Refresh in its list to try again.',
			/** While the operator has a platform switched off (`platform-off`). */
			paused:
				'If a whole platform stops working with us, we may pause it. You keep your Subscriptions and Posts, and new Posts arrive once it’s back.',
			headings: {
				links: 'Links that work',
				posts: 'What you get',
				older: 'Older posts',
				reading: 'In the app',
				limits: 'Limits',
			},
			pages: {
				youtube: {
					title: 'YouTube',
					summary: 'Channels and playlists, with every public video.',
					links: [
						'A channel’s page: youtube.com/@name, or an older /channel, /c or /user link.',
						'A public playlist, or a video opened from one.',
						'Links to a single video, Watch Later, Liked videos and Mixes don’t work.',
					],
					posts: [
						'Every public video, Shorts included. You can’t hide Shorts yet.',
					],
					older: ['All public videos of the channel or playlist.'],
					reading: [
						'Videos play in the app, and you can continue where you stopped.',
					],
					limits: [
						'Private and deleted videos don’t arrive.',
						'YouTube tells us only about the first 15 videos of a playlist. When a longer one gets a video at its end, it doesn’t arrive.',
						'Some creators don’t allow their videos to play outside YouTube. Open the original to watch those.',
					],
				},
				vimeo: {
					title: 'Vimeo',
					summary: 'Creators, with every public video.',
					links: [
						'A creator’s page: vimeo.com/name.',
						'Links to a video, an album or a channel don’t work.',
					],
					posts: ['Every public video of the creator.'],
					older: ['All of the creator’s public videos.'],
					reading: [
						'Videos play in the app, and you can continue where you stopped.',
					],
					limits: [
						'Videos after the newest 60 have no description. Some company accounts give only those 60.',
						'Private videos don’t arrive.',
					],
				},
				twitch: {
					title: 'Twitch',
					summary: 'Channels, with their past broadcasts.',
					links: [
						'A channel’s page: twitch.tv/name.',
						'Links to a video, a clip or a category don’t work.',
					],
					posts: [
						'Every past broadcast, once it has ended.',
						'Live streams, highlights, uploads and clips don’t arrive.',
					],
					older: [
						'The broadcasts Twitch still has, up to the newest 100. It deletes most of them after 7 to 60 days.',
					],
					reading: [
						'Broadcasts play in the app, and you can continue where you stopped.',
					],
					limits: [
						'When Twitch deletes a broadcast, its post stays but no longer plays.',
						'Broadcasts have no description.',
					],
				},
				spotify: {
					title: 'Spotify',
					summary: 'Podcasts, with every episode.',
					links: [
						'A show’s page: open.spotify.com/show/…',
						'Links to an episode, a music artist, an album or a playlist don’t work.',
					],
					posts: ['Every episode of the show.'],
					older: ['All episodes Spotify lists.'],
					reading: [
						'Episodes play in the app, and you can continue where you stopped.',
					],
					limits: [
						'Spotify’s player may play only a preview if you’re not signed in to Spotify in the same browser.',
						'An episode that Spotify doesn’t offer in our region can be missing.',
					],
				},
				soundcloud: {
					title: 'SoundCloud',
					summary: 'Artists, with every public track.',
					links: [
						'An artist’s page: soundcloud.com/name.',
						'Links to a track or a playlist don’t work.',
					],
					posts: ['Every public track. Reposts and likes don’t arrive.'],
					older: ['All of the artist’s public tracks.'],
					reading: [
						'Tracks play in the app, and you can continue where you stopped.',
					],
					limits: [
						'Some tracks play only a preview without a SoundCloud subscription.',
					],
				},
				bandcamp: {
					title: 'Bandcamp',
					summary: 'Artists and labels, with every release.',
					links: [
						'The artist’s or label’s address: name.bandcamp.com.',
						'An address of their own doesn’t work. Use the bandcamp.com one.',
					],
					posts: ['Every album and single track, once it’s out.'],
					older: ['All releases.'],
					reading: [
						'Releases play in the app. Bandcamp’s player doesn’t say where you stopped, so a release always starts from the beginning.',
					],
					limits: [
						'If you follow both a label and one of its artists, you see the releases they share twice.',
						'If the artist changes their bandcamp.com address, follow the new one.',
					],
				},
				bluesky: {
					title: 'Bluesky',
					summary: 'Accounts, without reposts.',
					links: ['An account’s profile: bsky.app/profile/name.'],
					posts: [
						'The account’s own posts, threads and quotes.',
						'Reposts and replies to other people are left out.',
					],
					older: ['All of the account’s posts.'],
					reading: ['The whole text and its images show in the app.'],
					limits: [
						'Sensitive images open on Bluesky. A post behind a warning shows only a link.',
						'Accounts that hide their posts from signed-out visitors can’t be followed.',
					],
				},
				mastodon: {
					title: 'Mastodon',
					summary: 'Accounts on any server, without boosts.',
					links: [
						'An account’s profile on its own server, such as mastodon.social/@name.',
					],
					posts: [
						'The account’s own public posts and threads.',
						'Boosts and replies to other people are left out.',
					],
					older: ['All public posts the server gives.'],
					reading: [
						'The whole text and its images show in the app. A content warning stays on the post.',
					],
					limits: [
						'Sensitive images open on Mastodon.',
						'Posts for followers only don’t arrive.',
						'Some servers don’t show posts to signed-out visitors. Their accounts can’t be followed.',
					],
				},
				telegram: {
					title: 'Telegram',
					summary: 'Public channels.',
					links: [
						'A public channel’s link: t.me/name.',
						'Private channels, groups, bots and people can’t be followed.',
					],
					posts: [
						'The channel’s own messages.',
						'Messages forwarded from elsewhere are left out.',
					],
					older: ['All of the channel’s own messages.'],
					reading: ['The whole text and its images show in the app.'],
					limits: [
						'If a channel changes its name, follow the new link.',
						'If a channel posts more than about 100 messages in a short time, some of them can be missing.',
						'Some channels turn off their public preview. Those can’t be followed.',
					],
				},
				medium: {
					title: 'Medium',
					summary: 'Writers and publications, with their newest articles.',
					links: [
						'A writer’s page: medium.com/@name or name.medium.com.',
						'A publication’s page: medium.com/name. For one on its own domain, use that domain’s feed: add /feed to its address.',
						'Links to an article, a list or a tag don’t work.',
					],
					posts: [
						'New articles. Replies to other people’s articles can be among them.',
					],
					older: [
						'Only about the newest 10 articles. Medium’s feeds hold no more.',
					],
					reading: ['Articles open in the app.'],
					limits: [
						'Member-only articles show only their beginning.',
						'If you follow both a writer and a publication, an article they share shows under only one of them.',
					],
				},
				rss: {
					title: 'RSS feeds',
					summary: 'Blogs, news sites, newsletters and podcasts.',
					links: [
						'A site’s ordinary address, or any page of it: we look for its feed. If it has several, you pick one.',
						'The address of an RSS or Atom feed itself.',
						'A show or an episode in Apple Podcasts: we follow the show’s own feed.',
					],
					posts: ['Everything the feed lists.'],
					older: [
						'All posts for Substack and most WordPress blogs. Other feeds often hold only their newest ones.',
					],
					reading: [
						'Articles open in the app. When a feed gives only the start, we load the whole article from its page the first time someone opens it or saves it to Later.',
						'Podcast episodes play in the app, with their notes. You can change the speed and skip, and an episode continues where you stopped.',
					],
					limits: [
						'Paid Substack posts show only their preview.',
						'Some sites refuse to give the whole article, or keep it for their subscribers. You then see the feed’s text and can open the original.',
						'A feed address that is personal to your membership, such as Patreon’s, can’t be followed: Sources are shared, so your paid episodes would reach other people.',
						'Some sites have no feed, or keep it where we can’t find it.',
					],
				},
			},
		},
		guides: {
			'getting-started': {
				title: 'Getting started',
				summary: 'Add your first Source and open a Post from it.',
				sections: [
					{
						heading: 'Add your first Subscription',
						steps: [
							'Choose Add a subscription: the plus in the navigation, or More on a phone.',
							'Paste a link to a channel, show, artist or account on YouTube, Vimeo, Twitch, Spotify, Apple Podcasts, SoundCloud, Bandcamp, Bluesky, Mastodon, Medium or Telegram, or to any site or blog. The Source shows up under it. If you type the link, choose Continue.',
							'If a site has several feeds, such as posts and comments, pick the one you want.',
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
							'To find something that fits the time you have, open Filters and choose a Length: under 20 minutes, 20 to 60 minutes, or over an hour. Progress narrows the list to videos and episodes you haven’t started, or have.',
							'A Post shows how long it takes to read, watch or hear when we know it. With a Length chosen, Posts without one are left out.',
						],
					},
					{
						heading: 'Use both',
						paragraphs: [
							'A Post can be in both. Your Favorites and Later stay when you unsubscribe from a Source.',
						],
					},
				],
			},
			'find-a-post': {
				title: 'Find a Post',
				summary: 'Search the titles and text of everything you follow.',
				sections: [
					{
						heading: 'Search all posts',
						steps: [
							'Choose Search in the navigation, or press Ctrl + K (⌘ + K on a Mac).',
							'Type what you remember. Results show up as you type.',
							'Choose a result to open it, or press Enter to see all results and filter them by Kind or Source.',
						],
						paragraphs: [
							'Search covers read and unread Posts from your Subscriptions, and everything in Favorites and Later. For a video or an episode, it looks in the title and description, not in what is said.',
						],
					},
					{
						heading: 'Narrow it down',
						paragraphs: [
							'A Post has to match every word you type. Other forms of a word count too: running also finds run.',
							'Put quotes around words that belong together: "solid state".',
							'Put a minus before a word to leave out Posts that have it: battery -car.',
							'If nothing matches, search shows Posts with similar words and says so.',
						],
					},
					{
						heading: 'Search titles only',
						paragraphs: [
							'If the text of Posts brings up too much, turn off Search inside Posts in Settings → General.',
						],
					},
					{
						heading: 'Filter one list',
						paragraphs: [
							'The filter box above a list looks only at the titles in that list. If it finds nothing, you can search all posts for the same words from there.',
						],
					},
				],
				action: 'Search all posts',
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
							'Turn on Notify me about new Posts, and choose if you want a push notification or an email too.',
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
					{
						heading: 'Get them while the app is closed',
						steps: [
							'Open Settings → Notifications on the device you want them on.',
							'Turn on Push and allow notifications when your browser asks.',
							'Turn on Push for your Subscriptions or your Digest.',
							'Choose Save changes.',
						],
						paragraphs: [
							'Do this in every browser you want them in. On an iPhone or iPad, add the app to your Home Screen first. Signing out stops them in that browser.',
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
							'Choose how often and at what time, and if you want it by push or email.',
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
			'mute-posts': {
				title: 'Mute posts',
				summary: 'Keep Posts you don’t want out of your lists.',
				sections: [
					{
						heading: 'Mute a word or phrase',
						steps: [
							'Open a Post’s or a Subscription’s options menu.',
							'Choose Mute posts like this…',
							'Type the word or phrase, and choose where it applies and for how long.',
							'Choose Mute.',
						],
						paragraphs: [
							'Matching new Posts aren’t unread, don’t notify you and stay out of Digests. The unread ones you already have are muted too, and Undo brings them back.',
							'Settings → Muting lists your rules. Deleting a rule brings the Posts it muted back as read.',
						],
					},
					{
						heading: 'Hide Shorts',
						paragraphs: [
							'A YouTube Subscription’s options menu has Hide Shorts. It mutes that channel’s Shorts and keeps its other videos.',
						],
					},
					{
						heading: 'See what was muted',
						paragraphs: [
							'Turn on Show muted in the Filters above a list. Each muted Post says why. Open it and choose Unmute to keep it.',
							'Search finds muted Posts too.',
						],
					},
				],
				action: 'Mute rules',
			},
			'read-and-share': {
				title: 'Read and share a Post',
				summary: 'Make the text comfortable, and pass a Post on.',
				sections: [
					{
						heading: 'Change the text',
						paragraphs: [
							'In Settings → Appearance, choose the font and the text size of an open Post. The preview below them shows your choice at once.',
							'They’re kept on this device, so your phone and your computer can differ.',
						],
					},
					{
						heading: 'Pass on the original',
						paragraphs: [
							'Copy link is on the open Post, and in the options menu of every Post in a list. It copies the address of the original.',
							'On devices that can share, Share is beside it and opens the device’s own share menu.',
						],
					},
				],
				action: 'Change the text',
			},
			'move-from-another-reader': {
				title: 'Move from another reader',
				summary: 'Import your feeds from a file, or take them with you.',
				action: 'Open Data settings',
				sections: [
					{
						heading: 'Import your feeds',
						steps: [
							'In your other reader, export your feeds. The file is called OPML.',
							'Here, open Settings → Data and choose Import a file.',
							'Choose the file, check what it holds, then confirm.',
						],
						paragraphs: [
							'Groups become Topics. A group with the name of a Topic you have fills that Topic.',
							'Sources you already follow stay where they are.',
							'New Subscriptions start with their existing Posts read and Notify off.',
							'It runs in the background, so you can close the page.',
						],
					},
					{
						heading: 'Bring your YouTube channels',
						steps: [
							'Open takeout.google.com and choose Deselect all.',
							'Select YouTube and YouTube Music. Under All YouTube data included, keep only subscriptions.',
							'Create the export. Google emails you when it is ready to download.',
							'Unpack the zip. The file is subscriptions.csv, in the subscriptions folder. The names can be in your Google account’s language.',
							'Here, open Settings → Data, choose Import a file, and choose that file.',
						],
						paragraphs: ['The channels are added outside your Topics.'],
					},
					{
						heading: 'If some feeds failed',
						steps: [
							'Open Settings → Data, choose Import a file, then Show the last import.',
							'Each failed feed says why. For sites that were down, wait a few minutes, then choose Try failed again.',
						],
					},
					{
						heading: 'Take your feeds with you',
						steps: [
							'Open Settings → Data and choose Download OPML.',
							'Import the file in another reader, or here in another account.',
						],
					},
				],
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
	/** Global search: finding any Post the reader may see by its title or text. */
	search: {
		/** The navigation's short label. */
		nav: 'Search',
		/** The name of the page, its field and the overlay. */
		title: 'Search all posts',
		carryOver: (words: string) => `Search all posts for “${words}”`,
		/** A filter found nothing in New posts, or in another list. */
		noTitlesInNewPosts: 'No titles match in New posts',
		noTitles: 'No titles match',
		maybeReadOrText: 'It may be in a Post you’ve read, or in the text.',
		maybeTextOrElsewhere: 'It may be in the text, or in another list.',
		/** The same while search looks at titles only. */
		maybeRead: 'It may be in a Post you’ve read.',
		maybeElsewhere: 'It may be in another list.',
		intro: 'Searches the titles and text of everything you follow.',
		introTitles: 'Searches the titles of everything you follow.',
		openResult: 'Open a result to read it here.',
		/** The overlay's last line, which opens the page. */
		seeAll: (count: number) =>
			count === 1
				? 'See the result, with filters'
				: `See all ${count} results, with filters`,
		count: (count: number) => (count === 1 ? '1 result' : `${count} results`),
		results: 'Results',
		approximate: (words: string) =>
			`No exact matches for “${words}”. Showing similar words.`,
		nothing: (words: string) => `No Posts match “${words}”`,
		nothingTip: 'Try fewer or different words.',
		filtersHide: 'Your filters may be hiding some.',
		nothingInTitles: (words: string) => `No titles match “${words}”`,
		/** Followed by a link to Settings and a full stop. */
		titlesOnly: 'Only titles are searched. You can change this in',
		downTitle: 'Search isn’t available right now',
		downDescription: 'You can still filter any list by title.',
		searching: 'Searching…',
		clear: 'Clear the search',
		filterByKind: 'Filter results by Kind',
		openPost: 'Open Post',
		order: 'Sort results',
		best: 'Best match',
		newest: 'Newest',
		oldest: 'Oldest',
		backToResults: 'Back to results',
		setting: 'Search inside Posts',
		settingDescription:
			'Also look in the text of Posts and descriptions. When off, search matches titles only.',
	},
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
			'search.focus': 'Filter this list',
			'search.open': 'Search all posts',
			'post.toggleRead': 'Read or unread',
			'post.favorite': 'Favorite',
			'post.later': 'Later',
			'post.openOriginal': 'Open the original',
			'post.copyLink': 'Copy link',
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
			/** Meta on Apple devices. */
			command: '⌘',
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
		reserved: (key: string) => `${key} is reserved. Choose another key.`,
		invalid: 'This key can’t be used. Choose another key.',
		resetAll: 'Reset all shortcuts',
		resetAllButton: 'Reset all',
		resetAllTitle: 'Reset all shortcuts?',
		resetAllDescription: (count: number) =>
			count === 1
				? 'The key you changed goes back to its default.'
				: `The ${count} keys you changed go back to their defaults.`,
		keepShortcuts: 'Keep my shortcuts',
		resetting: 'Resetting…',
	},
	topics: {
		organizedList: 'Organized list',
		topicUnavailable: 'Topic unavailable',
		/** The Topics didn't load: the column lists Subscriptions without them. */
		loadFailed: (reason: string) =>
			`Couldn’t load your Topics. Organizing is paused. ${reason}`,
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
		discardDescription: 'You’ll lose your changes to Topics and their order.',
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
		channels: 'Channels',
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
			'You’ll stop hearing about their new Posts. To undo this, turn each Subscription back on.',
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
		pushOption: 'By push',
		digestPush: 'Push my Digest',
		pushOff: 'Push is off; your choices are kept.',
		turnOnPush: 'Turn on Push',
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
		pushFor: (title: string) => `Push new Posts from ${title}`,
		pushCaption: 'Push',
		loading: 'Loading notification settings…',
		loadFailed: 'Couldn’t load your notification settings.',
		bellOn: (title: string) => `Notifications on for ${title}`,
		bellOff: (title: string) => `Notifications off for ${title}`,
		notifyMe: 'Notify me about new Posts',
		inAppLocked: 'In the app (always)',
		emailMe: 'By email',
		notificationsMenu: 'Notifications',
		popoverTitle: 'Notifications',
		notificationsOn: 'Notifications on',
	},
	/** Settings → Notifications → Channels: Push and the browsers it reaches. */
	push: {
		channel: 'Push',
		channelDescription:
			'Get notifications even while the app is closed. Turning this off pauses Push in every browser and keeps your choices.',
		turningOn: 'Waiting for your browser…',
		thisBrowser: 'This browser',
		thisBrowserDescription: 'Applies at once, to this browser only.',
		otherBrowsers: 'Other browsers',
		on: (browser: string, os: string) => `${browser} on ${os}`,
		browserOn: (os: string) => `A browser on ${os}`,
		unknownBrowser: 'Unknown browser',
		added: (date: string) => `Added ${date}`,
		remove: 'Remove',
		removing: 'Removing…',
		removeFor: (name: string) => `Remove ${name}`,
		removeTitle: (name: string) => `Remove ${name}?`,
		removeDescription:
			'It stops getting your notifications. To undo this, turn Push on again in that browser.',
		keepBrowser: 'Keep browser',
		blocked: 'Your browser blocks notifications from this site.',
		blockedSteps:
			'To unblock them, open the site settings beside the address (on a phone, in the browser’s menu), allow Notifications, then turn this on again.',
		dismissed:
			'Your browser didn’t get permission. Turn this on again and choose Allow.',
		unsupported: 'This browser can’t get push notifications.',
		install:
			'On an iPhone or iPad, first add the app to your Home Screen: choose Share, then Add to Home Screen. Open it from there and turn this on.',
		turnOnFailed:
			'Couldn’t turn on Push in this browser. Check your connection, then try again.',
		loadFailed: 'Couldn’t load your browsers.',
	},
	/** Save and Discard on Settings tabs, and the unsaved-changes confirmation. */
	saveBar: {
		save: 'Save changes',
		saving: 'Saving…',
		saved: 'Changes saved',
		unsaved: 'Unsaved changes',
		/** Every write of the Save failed. */
		failedAll: (detail: string) => `Your changes weren’t saved. ${detail}`,
		/** Some writes of the Save failed; the rest are saved. */
		failedSome: (detail: string) => `Some changes weren’t saved. ${detail}`,
		discard: 'Discard',
		leaveTitle: 'Discard unsaved changes?',
		leaveDescription: 'You’ll lose the settings you changed.',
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
		loadMoreFailed: 'Couldn’t load older notifications.',
		emptyTitle: 'No notifications yet',
		emptyDescription:
			'Turn on a Subscription’s bell to hear about new Posts. Digests show up here too.',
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
	/** Reading settings: how the text of an open Post looks. */
	reading: {
		font: 'Post font',
		description: 'Only for the text of an open Post.',
		fonts: { sans: 'Sans serif', serif: 'Serif' },
		size: 'Post text size',
		sizes: {
			1: 'Small',
			2: 'Standard',
			3: 'Large',
			4: 'Larger',
			5: 'Largest',
		},
		preview: 'Your text looks like this',
		sampleHeading: 'A quiet morning',
		sampleText:
			'The kettle clicked off and the street was still empty. She opened the window, sat down with the long article she had saved on Tuesday, and read it to the end.',
	},
	light: 'Light',
	dark: 'Dark',
	close: 'Close',
	linkToSubscribe: 'Link to subscribe',
	https: 'https://…',
	noPostsYet: 'No posts yet',
	subscriptionReadHistory:
		'Existing Posts start read and new ones arrive unread. Resubscribing keeps your read history.',
	openOriginal: 'Open original',
	copyLink: 'Copy link',
	linkCopied: 'Link copied',
	linkNotCopied:
		'Couldn’t copy the link. Open the original and copy it from there.',
	share: 'Share',
	linkNotShared: 'Couldn’t share the link. Copy it instead.',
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
	discardLinkDescription: 'You’ll lose the link you entered.',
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
	/** The end of a Subscription's list whose platform has no older Posts. */
	partialHistory: {
		medium: 'Medium gives only the newest articles.',
		twitch:
			'Twitch keeps most broadcasts for a limited time, and gives only the newest 100.',
	},
	morePostsFailed: 'Couldn’t load more Posts.',
	unfollowedSourceDescription: 'Subscribe to follow this source again.',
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
	lengthFilter: 'Length',
	anyLength: 'Any length',
	lengths: {
		short: 'Under 20 min',
		medium: '20–60 min',
		long: 'Over 1 h',
	},
	progressFilter: 'Progress',
	anyProgress: 'Any progress',
	progresses: {
		'not-started': 'Not started',
		'in-progress': 'In progress',
	},
	/** Under the Progress filter: articles have none. */
	progressHint: 'Videos and episodes only.',
	clearFilters: 'Clear filters',
	sortBy: 'Sort by',
	filterSubscriptionsByKind: 'Filter subscriptions by Kind',
	unsubscribe: 'Unsubscribe',
	unsubscribeConfirm: (name: string) => `Unsubscribe from ${name}?`,
	unsubscribeDescription: 'Your Favorites, Later and read history are kept.',
	keepSubscription: 'Keep subscription',
	// Email unsubscribe page (/unsubscribe, opened from email links)
	emailUnsubscribePageTitle: 'Email preferences',
	emailUnsubscribeChecking: 'Checking your link…',
	emailUnsubscribeSourceQuestion: (title: string) =>
		`Stop emails from ${title}?`,
	emailUnsubscribeThisSourceQuestion: 'Stop emails from this Source?',
	emailUnsubscribeSourceDescription:
		'You’ll still see its new Posts in your notifications. Your other emails don’t change.',
	emailUnsubscribeStopEmails: 'Stop emails',
	emailUnsubscribeDigestQuestion: 'Stop Digest emails?',
	emailUnsubscribeDigestDescription:
		'Digests still appear in the app. Your other emails don’t change.',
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
		'It may be incomplete or no longer valid. Choose which emails you get in Settings.',
	emailUnsubscribeManageNotifications: 'Manage notifications',
	skipToContent: 'Skip to content',
	mediaCrawler: 'Media Crawler',
	yourReadingSpace: 'Your reading space',
	everythingYouFollowInOneReader: 'Everything you follow, in one reader.',
	readerIntroduction: 'Posts, videos and podcasts from the Sources you choose.',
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
						'We store your Subscriptions and Topics, what you have read, your Favorites, Later list, and playback progress. We store when you last opened the app, to check your Sources more often while you use it. We also store your settings, Notifications and Digests, and delivery records for their emails. If you turn on Push, we store the address your browser’s push service gave it, its encryption keys, and the browser’s and system’s names, until you turn it off, sign out or delete your account. The service uses IP addresses to limit sign-in requests and help prevent abuse.',
						'TODO: Confirm the legal basis for each use of personal data and add the retention periods for security logs and expired sign-in records.',
					],
				},
				{
					heading: 'Providers and content',
					paragraphs: [
						'The app and its data are hosted on Railway in EU West. Resend receives your address and email contents to deliver sign-in codes, account deletion notices and optional Digests and Notifications.',
						'If you turn on Push, notifications go through your browser’s push service, such as Google’s, Mozilla’s or Apple’s. They are encrypted, so that service can’t read them, but it sees when one is sent.',
						'We fetch public Sources, save their Posts and archive some images. When a feed gives only the start of an article, we also load the article from its page. Your browser may request images from their original hosts or connect to YouTube, Vimeo, Twitch, Spotify, SoundCloud and Bandcamp to load their players. An RSS podcast’s episode comes straight from the podcast’s own host, and from any service that host sends it through, once you press play. Those providers can receive your IP address and handle those requests under their own privacy policies. Twitch’s player learns which broadcast you opened, where to continue it and the address of this site, but not which list or Post is open.',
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
						'Media Crawler lets you follow public RSS feeds, YouTube, Twitch and Telegram channels, Vimeo creators, Spotify shows, SoundCloud and Bandcamp artists, and Bluesky and Mastodon accounts. Keep your sign-in codes private and only use an email address you control.',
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
	readerTagline: 'Read, watch and listen in one place.',
	supportedSubscriptions: 'Supported subscriptions',
	whatYouCanFollow: 'What you can follow',
	articlesAndRSSFeeds: 'Articles, RSS feeds, Bluesky, Mastodon and Telegram',
	youTubeChannels: 'YouTube, Vimeo and Twitch channels',
	spotifyShows: 'Spotify shows, SoundCloud and Bandcamp',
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
			'Turn on Digests to get a daily or weekly list of new Posts.',
		digestSettings: 'Digest settings',
		showOlder: 'Show older Digests',
		loadingOlder: 'Loading older Digests…',
		allMutedDescription:
			'To see them, open one of its Subscriptions and turn on Show muted in Filters.',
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
			'Can’t reach Media Crawler. Check your connection, then try again.',
		unavailable: 'Media Crawler is briefly unavailable. Try again shortly.',
		server: 'Something broke on our side. Try again in a moment.',
		rateLimited: (wait: string) =>
			`You’re doing that too often. Try again ${wait}.`,
		sessionEnded: 'Your session ended. Sign in again.',
		forbidden: 'This belongs to another account. Sign in with that one.',
		notFound: 'This isn’t available anymore.',
		searchUnavailable:
			'Search isn’t available right now. You can still filter any list by title.',
		invalidRequest: 'That didn’t go through. Reload the page, then try again.',
		invalidLink: 'Enter a public link that starts with https:// or http://.',
		invalidYouTubeLink: 'Paste a link to a YouTube channel or playlist.',
		invalidYouTubePlaylist:
			'Only public playlists can be followed, not Watch Later, Liked videos or a Mix. Paste a public YouTube playlist link.',
		invalidSpotifyLink: 'Paste a link to a Spotify show.',
		personalFeed:
			'This address is personal to your membership. Sources here are shared, so following it would give your paid episodes to other people.',
		podcastNotFound:
			'Couldn’t find this show in Apple Podcasts. Check the link.',
		podcastWithoutFeed:
			'This show plays only in Apple Podcasts: it has no public feed.',
		noFeedFound:
			'We couldn’t find a feed on this page, so the site may not have one.',
		notAFeed: 'This link isn’t a feed. Try the Source’s RSS link.',
		youtubeUnreadable:
			'Couldn’t read this YouTube channel or playlist. Check the link.',
		spotifyUnreadable: 'Couldn’t read this Spotify show. Check the link.',
		invalidProfileLink:
			'This link isn’t an account or a channel. Paste a link to its page.',
		profileUnreadable: 'Couldn’t find this account or channel. Check the link.',
		profilePrivate:
			'Its posts are only for signed-in people or the app, so you can’t follow it here.',
		sourceUnavailable: 'This Source isn’t responding. Try again later.',
		sourceRemoved: 'This Source is no longer at its link.',
		platformOff:
			'Media Crawler has paused this platform for now. Try again later.',
		previewRequired: 'Check the link first, then subscribe.',
		alreadySubscribed: 'You already follow this Source.',
		notSubscribed:
			'You no longer follow this Source. Subscribe again to see its Posts.',
		postNotFound: 'This Post is gone. Reload to see the latest.',
		notificationNotFound: 'This notification is no longer available.',
		digestNotFound:
			'This Digest isn’t available. It may belong to another account.',
		listChanged: 'This list changed. Try again to load the latest.',
		topicNotFound: 'This Topic no longer exists. Reload to see your Topics.',
		invalidTopic: 'A Topic needs a name and can’t go inside itself.',
		staleTopicStructure:
			'Your Topics changed while you were editing. Reload the page.',
		invalidImportFile:
			'This is neither an OPML file nor YouTube’s subscriptions.csv. Choose another one.',
		importTooLarge: 'This file is too large to import.',
		importTooManyFeeds:
			'This file has too many feeds to import. Split it, then import each part.',
		importEmpty: 'There are no feeds in this file. Choose another one.',
		muteRuleNotFound: 'This rule no longer exists.',
		invalidMuteRule: 'Enter a word or phrase of up to 100 characters.',
		tooManyMuteRules:
			'You have 200 Mute rules, the most there can be. Delete one first.',
		shortsNotSupported: 'Only YouTube Subscriptions have Shorts.',
		importRunning: 'An import is still running. Wait until it finishes.',
		severalFeeds:
			'This site has several feeds. Paste its link in Add a subscription to pick one.',
		invalidTimezone: 'Choose a time zone from the list.',
		invalidDigestSettings: 'Choose a day and time for your Digest.',
		invalidSettings: 'Some settings aren’t valid. Check them, then save again.',
		invalidPushDevice:
			'This browser can’t be registered for push notifications. Try another browser.',
		invalidShortcut: 'This key can’t be used. Choose another key.',
		shortcutReserved: 'This key is reserved. Choose another key.',
		shortcutConflict:
			'Another action already uses this key. Choose another key.',
		notConfirmed: 'Type your account email exactly as shown to confirm.',
		invalidUnsubscribeLink:
			'This link doesn’t work. Choose which emails you get in Settings.',
		invalidEmail: 'Enter a valid email address, like name@example.com.',
		invalidCode: 'That code didn’t work. Check it or resend the code.',
		codeTooSoon: (wait: string) =>
			`We just sent a code. Ask for another ${wait}.`,
		emailNotSent: 'Couldn’t send the sign-in email. Try again in a moment.',
		sourceUnreachable:
			'We couldn’t reach this Source for several days, so we stopped checking it. Refresh to try again.',
		refreshFailed: 'Couldn’t check for new Posts. We’ll keep trying.',
		waitMoment: 'in a moment',
		waitSeconds: (count: number) =>
			`in ${count} ${count === 1 ? 'second' : 'seconds'}`,
		waitMinutes: (count: number) =>
			`in about ${count} ${count === 1 ? 'minute' : 'minutes'}`,
		waitHours: (count: number) =>
			`in about ${count} ${count === 1 ? 'hour' : 'hours'}`,
		/** Global banner while the account can't be read; the shell retries on its own (backoff, focus, back online). */
		connectionOffline: 'You’re offline. We’ll reconnect when you’re back.',
		connectionUnreachable: 'Can’t reach Media Crawler. We’ll keep trying.',
		connectionUnavailable:
			'Media Crawler is briefly unavailable. We’ll keep trying.',
		connectionRateLimited: (wait: string) =>
			`Media Crawler is busy. We’ll try again ${wait}.`,
		connectionRefused: 'Couldn’t load your account. We’ll keep trying.',
		/** The reader while the account can't be read yet: never the signed-out intro. */
		readerWaitingTitle: 'Waiting for Media Crawler',
		readerWaitingDescription: 'Your Subscriptions open as soon as it answers.',
		/** Settings while the account can't be read yet: never the signed-out tabs. */
		settingsWaitingTitle: 'Waiting for Media Crawler',
		settingsWaitingDescription: 'Your settings open as soon as it answers.',
		/** The error route (`+error.svelte`). */
		pageNotFoundTitle: 'Page not found',
		pageNotFoundDescription: 'This page doesn’t exist or has moved.',
		pageErrorTitle: 'This page didn’t open',
		pageErrorDescription: 'Try again, or go back to your Subscriptions.',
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
	signInDescription: 'We’ll email you a sign-in code.',
	enterTheSixDigitCodeSentTo: 'Enter the six-digit code sent to',
	signedInAs: 'Signed in as',
	goToSubscriptions: 'Go to subscriptions',
	emailAddress: 'Email address',
	sixDigitCode: 'Six-digit code',
	changeEmail: 'Change email',
	resendCode: 'Resend code',
	sourceUnavailable: 'Source unavailable',
	chooseASourceToStartReading: 'Choose a Source to start reading',
	nothingToReadYet: 'Nothing to read yet',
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
	filterSources: 'Filter sources',
	filterPosts: 'Filter posts',
	filterSubscriptions: 'Filter subscriptions',
	filterByTitle: 'Filter by title',
	sortSources: 'Sort sources',
	sortPosts: 'Sort posts',
	untitledPost: 'Untitled post',
	removeFromFavorites: 'Remove from Favorites',
	addToFavorites: 'Add to Favorites',
	savedForLater: 'Saved for Later',
	savedForLaterDescription: 'Saved for Later.',
	/** How long a Post takes to read, watch or hear. */
	length: (hours: number, minutes: number) =>
		[hours ? `${hours} h` : '', minutes ? `${minutes} min` : '']
			.filter(Boolean)
			.join(' '),
	/** The same, in the row's description for screen readers. */
	lengthDescription: (length: string) => `Length: ${length}.`,
	/** A video or podcast row's progress: whole minutes left, at least one. */
	minutesLeft: (minutes: number) => `${minutes} min left`,
	/** The same, in the row's description for screen readers. */
	minutesLeftDescription: (minutes: number) => `${minutes} min left.`,
	/** The app's own player, for an RSS podcast's episode. */
	audio: {
		player: (title: string) => `Player: ${title}`,
		play: 'Play',
		pause: 'Pause',
		back: (seconds: number) => `Back ${seconds} seconds`,
		ahead: (seconds: number) => `Ahead ${seconds} seconds`,
		position: 'Position',
		time: (position: string, duration: string) => `${position} of ${duration}`,
		speed: 'Speed',
		times: (speed: number) => `${speed}×`,
		failed: 'Couldn’t play this episode.',
		retry: 'Try again',
	},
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
	clearYourFilters: 'Clear your filters.',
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
	tryOtherWordsOrClearYourFilters: 'Try other words or clear your filters.',
	addAYouTubeChannelASpotifyShowOrAnRSSLink:
		'Add a channel, show, artist or account on YouTube, Vimeo, Twitch, Spotify, Apple Podcasts, SoundCloud, Bandcamp, Bluesky, Mastodon, Medium or Telegram, or an RSS link.',
	all: 'All',
	noSubscriptionsYet: 'No subscriptions yet',
	noPostSubscriptions: 'No post subscriptions',
	noVideoSubscriptions: 'No video subscriptions',
	noPodcastSubscriptions: 'No podcast subscriptions',
	subscriptionActions: 'Subscription actions',
	signingOut: 'Signing out\u2026',
	pickAFeed: 'This site has several feeds. Pick one:',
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
		'This post isn’t in this Source. Choose another from the list.',
	sort: 'Sort',
	subscriptionPreviewEmptyDescription:
		'No posts yet. Subscribe to get new ones.',
	subscriptionLinkHelp:
		'Paste a link to a channel, show, artist or account on YouTube, Vimeo, Twitch, Spotify, Apple Podcasts, SoundCloud, Bandcamp, Bluesky, Mastodon, Medium or Telegram, or any site with an RSS feed.',
	unsubscribeSource: (title: string) => `Unsubscribe from ${title}`,
	subscriptionActionsFor: (title: string) =>
		`Subscription actions for ${title}`,
	favorited: 'Favorited',
	favorite: 'Favorite',
	thisSubscription: 'this subscription',
	noWrittenContentRecovery:
		'Use Open original to see it on the Source’s website.',
	retrying: 'Retrying…',
	data: 'Data',
	account: 'Account',
	imports: {
		title: 'Import subscriptions',
		description: 'From another reader’s OPML file, or from YouTube.',
		action: 'Import a file',
		dialogDescription:
			'Most readers can export your feeds as an OPML file. Groups in it become Topics.',
		youtubeDescription:
			'For YouTube, choose the subscriptions.csv file from Google Takeout. If you downloaded a zip, unpack it first.',
		chooseFile: 'Choose a file',
		chooseAnother: 'Choose another file',
		reading: 'Reading the file…',
		lastReport: 'Show the last import',
		summary: (feeds: number, groups: number) =>
			`${feeds} ${feeds === 1 ? 'feed' : 'feeds'}${groups > 0 ? ` in ${groups} ${groups === 1 ? 'group' : 'groups'}` : ''}`,
		summaryFollowed: (count: number) =>
			`You already follow ${count} of them. They stay where they are.`,
		summaryRules:
			'New Subscriptions start with their existing Posts read and Notify off.',
		confirm: (feeds: number) =>
			`Import ${feeds} ${feeds === 1 ? 'feed' : 'feeds'}`,
		starting: 'Starting…',
		running: (done: number, total: number) => `${done} of ${total} feeds`,
		runningTitle: 'Importing',
		runningHint: 'You can close this and keep reading.',
		finishedTitle: 'Import finished',
		finished: (subscribed: number, failed: number) =>
			`${subscribed} subscribed${failed > 0 ? `, ${failed} failed` : ''}`,
		outcomes: {
			failed: (count: number) => `Failed (${count})`,
			subscribed: (count: number) => `Subscribed (${count})`,
			alreadySubscribed: (count: number) => `Already subscribed (${count})`,
		},
		retry: 'Try failed again',
		another: 'Import another file',
		discard: 'The file you chose won’t be imported.',
	},
	exportSubscriptions: 'Export subscriptions',
	exportSubscriptionsDescription: 'For importing into another reader.',
	exportedAsLinks: (sources: string[]) =>
		`Saved as links, because other readers can’t follow them: ${listOf(sources)}.`,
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
		'This permanently deletes your account, subscriptions, reading history, Favorites and Later. You can’t undo this.',
	typeEmailToConfirm: (email: string) => `Type ${email} to confirm`,
	keepAccount: 'Keep account',
	deletePermanently: 'Delete permanently',
	deleting: 'Deleting…',
	unreadPosts: (count: number) => `${count} unread`,
} as const
