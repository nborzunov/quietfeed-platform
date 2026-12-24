<script lang="ts">
	import type { Snippet } from 'svelte'
	import type { Attachment } from 'svelte/attachments'
	import { goto } from '$app/navigation'
	import Rail from '#lib/components/rail.svelte'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import { unreadTotal } from '#lib/reader/unread.ts'
	import { finePointer } from '#lib/shortcuts/pointer.ts'
	import { searchOverlay } from '#lib/search/overlay.ts'
	import { createShellState } from '#lib/shell/state.ts'

	/**
	 * The rail around a page outside the reader (Notifications, Digests, Search), so
	 * desktop keeps its navigation and mobile its bottom bar. The page renders
	 * its own `<main id="reader">` as `children`.
	 */
	let {
		account,
		view = '',
		children,
	}: {
		account: { id: string; email: string; searchEnabled: boolean }
		/** `search` on the search page, which the rail shows as current. */
		view?: '' | 'search'
		children: Snippet
	} = $props()

	const shell = createShellState({
		navigate: (href, options) => goto(href, options),
	})
	const signingOut = shell.signingOut

	/** Keeps the Subscriptions badge current while the page is open. */
	const trackUnread: Attachment = () => {
		unreadTotal.start(account.id)
		return () => unreadTotal.stop()
	}
</script>

<div {@attach trackUnread} class="app-shell mobile-app-shell">
	<Rail
		{view}
		elsewhere
		searchEnabled={account.searchEnabled}
		email={account.email}
		addOpen={false}
		unread={$unreadTotal}
		notificationUnread={$notificationFeed.unreadCount}
		signingOut={$signingOut}
		shortcutsAvailable={$finePointer}
		onSearch={searchOverlay.request}
		onAdd={() => void shell.add()}
		onShortcuts={() => void shell.shortcuts()}
		onSignOut={() => void shell.signOut()}
	/>
	<div class="order-1 min-h-0 overflow-y-auto md:order-2" data-shell-viewport>
		{@render children()}
	</div>
</div>
