<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import favicon from '#lib/assets/favicon.svg'
	import type { Attachment } from 'svelte/attachments'
	import { untrack } from 'svelte'
	import type { LayoutProps } from './$types'
	import { goto, invalidateAll, onNavigate } from '$app/navigation'
	import { onAccountChangedElsewhere, onSessionExpired } from '#lib/api.ts'
	import { createReconnect } from '#lib/auth/reconnect.ts'
	import { navigateForced } from '#lib/auth/forced-navigation.ts'
	import { Tooltip } from 'bits-ui'
	import ConnectionBanner from '#lib/components/connection-banner.svelte'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import { subscriptionImport } from '#lib/imports/state.ts'
	import { muting } from '#lib/muting/state.ts'
	import MuteRuleDialog from '#lib/components/muting/mute-rule-dialog.svelte'
	import { sharedRealtime } from '#lib/realtime/state.ts'
	import { SESSION_ENDED_PARAM } from '#lib/auth/session.ts'
	import { page } from '$app/state'
	import { startPushSession } from '#lib/push/account.ts'
	import { followPushClicks } from '#lib/push/clicks.ts'
	import SearchOverlay from '#lib/components/search/search-overlay.svelte'
	import { glide } from '#lib/navigation/view-transition.ts'
	import { searchOverlay } from '#lib/search/overlay.ts'
	import { eventStep } from '#lib/shortcuts/keys.ts'
	import SequenceHint from '#lib/components/sequence-hint.svelte'
	import ToastRegion from '#lib/components/toast-region.svelte'
	import { toasts } from '#lib/toasts/toasts.ts'
	import {
		TOOLTIP_DELAY_MS,
		TOOLTIP_SKIP_DELAY_MS,
	} from '#lib/components/tooltip-timing.ts'
	import ShortcutListDialog from '#lib/components/shortcut-list-dialog.svelte'
	import { kindFromParam } from '#lib/reader/href.ts'
	import {
		hiddenActions,
		sequenceHintRows,
		shortcutListGroups,
	} from '#lib/shortcuts/list.ts'
	import {
		appShortcuts,
		SHORTCUT_SETTINGS_HREF,
	} from '#lib/shortcuts/navigation.ts'
	import { get } from 'svelte/store'
	import { finePointer } from '#lib/shortcuts/pointer.ts'
	import {
		listenForShortcuts,
		sequenceHint,
		shortcuts,
		useShortcuts,
	} from '#lib/shortcuts/state.ts'
	// Applies this device's reading settings, on every page.
	import '#lib/reader/reading.svelte.ts'
	import './layout.css'

	let { data, children }: LayoutProps = $props()
	let accountId = $derived(data.account?.id)
	let searchEnabled = $derived(data.account?.searchEnabled ?? false)
	const overlayResults = searchOverlay.results
	/** Global search for the signed-in reader: the overlay and its shortcut. */
	const holdSearch: Attachment = () => {
		if (!accountId || !searchEnabled) return
		const disconnect = searchOverlay.connect((href) => goto(href))
		const stopKey = useShortcuts({ 'search.open': searchOverlay.request })
		return () => {
			stopKey()
			disconnect()
		}
	}
	onNavigate((navigation) => {
		if (!$searchOverlay.open) return
		// The overlay becomes the search page; any other navigation just closes it.
		if ($searchOverlay.leaving) return glide(navigation, searchOverlay.close)
		searchOverlay.close()
	})
	/** Reading the account again: retried by itself while it fails. */
	const reconnect = createReconnect({
		reload: invalidateAll,
		state: () => data,
	})
	/**
	 * While the account can't be read, retry with backoff, and at once when the
	 * window regains focus or the browser is back online (unless a 429 asked to wait).
	 */
	const retryWhileDown: Attachment = () => {
		if (!data.connection) return
		// Only the connection restarts the loop, not every reload of `data`.
		untrack(reconnect.start)
		const nudge = () => void reconnect.nudge()
		window.addEventListener('online', nudge)
		window.addEventListener('focus', nudge)
		return () => {
			reconnect.stop()
			window.removeEventListener('online', nudge)
			window.removeEventListener('focus', nudge)
		}
	}
	/** Another tab signed in or out: read the account again so this one never shows the old one. */
	const followOtherTabs: Attachment = () =>
		onAccountChangedElsewhere(() => void invalidateAll())
	/** A push notification was clicked: the service worker focused this tab and says where to go. */
	const openPushClicks: Attachment = () =>
		followPushClicks((href) => goto(href))
	/**
	 * The signed-in app shell: holds the shared live stream open and runs the
	 * Notification feed on it, both released on sign-out. Other live consumers
	 * (unread totals, Source refresh state) join the same stream in their own
	 * containers via `sharedRealtime().on(...)`.
	 */
	const holdSession: Attachment = () => {
		if (!accountId) return
		const release = sharedRealtime().connect()
		notificationFeed.start()
		const stopImports = subscriptionImport.connect(invalidateAll)
		const stopMuting = muting.connect(accountId)
		const endPushSession = startPushSession(accountId)
		// The account's keyboard shortcuts, and the ones that work on every page.
		void shortcuts.load()
		const stopListening = listenForShortcuts()
		const stopAppShortcuts = useShortcuts(
			appShortcuts({
				navigate: (href) => void goto(href),
				kind: () => kindFromParam(page.url.searchParams.get('kind')),
				// The list shows keycaps, which touch-only devices never show.
				openList: () => {
					if (get(finePointer)) shortcuts.setListOpen(true)
				},
			}),
		)
		// A request answered 401 `signed-out`: go back to Sign in calmly, once.
		let ended = false
		const stopWatching = onSessionExpired(() => {
			if (ended) return
			ended = true
			void navigateForced(() =>
				goto(`/sign-in?${SESSION_ENDED_PARAM}`, { invalidateAll: true }),
			)
		})
		return () => {
			endPushSession()
			stopAppShortcuts()
			stopListening()
			shortcuts.clear()
			stopWatching()
			notificationFeed.stop()
			stopImports()
			stopMuting()
			release()
		}
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<div
	{@attach holdSession}
	{@attach holdSearch}
	{@attach retryWhileDown}
	{@attach followOtherTabs}
	{@attach openPushClicks}
	class="min-h-[100dvh] bg-canvas text-ink antialiased"
>
	<a
		href="#reader"
		class="skip-link rounded-xl bg-ink px-3 py-2 text-base font-bold text-canvas"
	>
		{m.skipToContent}
	</a>
	{#if data.connection}
		<ConnectionBanner
			connection={data.connection}
			retryAfterSeconds={data.retryAfterSeconds}
			busy={$reconnect.busy}
			onRetry={reconnect.now}
		/>
	{/if}
	<!-- The one provider for every Tip: the first waits, neighbours open at once (tooltip-timing.ts). -->
	<Tooltip.Provider
		delayDuration={TOOLTIP_DELAY_MS}
		skipDelayDuration={TOOLTIP_SKIP_DELAY_MS}
	>
		{@render children()}
	</Tooltip.Provider>
	<ToastRegion
		toasts={$toasts}
		onDismiss={toasts.dismiss}
		onUndo={toasts.undo}
		onHold={toasts.hold}
	/>
	{#if accountId}
		<MuteRuleDialog
			form={$muting.form}
			onChange={muting.change}
			onSave={() => void muting.save()}
			onRequestClose={muting.requestClose}
			onKeepEditing={muting.keepEditing}
			onDiscard={muting.discard}
		/>
		<ShortcutListDialog
			open={$shortcuts.listOpen}
			groups={shortcutListGroups(
				$shortcuts.bindings,
				hiddenActions(data.account),
			)}
			settingsHref={SHORTCUT_SETTINGS_HREF}
			onOpenChange={shortcuts.setListOpen}
		/>
		{#if searchEnabled}
			<SearchOverlay
				view={$searchOverlay}
				results={$overlayResults}
				searchText={data.account?.searchText ?? true}
				isOpenKey={(event) =>
					eventStep(event) === $shortcuts.bindings['search.open']}
				onType={searchOverlay.type}
				onMove={searchOverlay.move}
				onEnter={searchOverlay.enter}
				onOpenPost={searchOverlay.openPost}
				onOpenPage={searchOverlay.openPage}
				onRetry={overlayResults.retry}
				onClose={searchOverlay.close}
			/>
		{/if}
		<SequenceHint
			step={$sequenceHint}
			rows={$sequenceHint
				? sequenceHintRows($shortcuts.bindings, $sequenceHint)
				: []}
		/>
	{/if}
</div>
