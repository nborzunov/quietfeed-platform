<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import favicon from '#lib/assets/favicon.svg'
	import type { Attachment } from 'svelte/attachments'
	import type { LayoutProps } from './$types'
	import { goto, invalidateAll } from '$app/navigation'
	import { onSessionExpired } from '#lib/api.ts'
	import ConnectionBanner from '#lib/components/connection-banner.svelte'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import { sharedRealtime } from '#lib/realtime/state.ts'
	import { SESSION_ENDED_PARAM } from '#lib/auth/session.ts'
	import './layout.css'

	let { data, children }: LayoutProps = $props()
	let accountId = $derived(data.account?.id)
	let reconnecting = $state(false)
	async function reconnect() {
		if (reconnecting) return
		reconnecting = true
		try {
			await invalidateAll()
		} finally {
			reconnecting = false
		}
	}
	/** While the API is not answering, try again as soon as the browser is back online. */
	const retryWhenOnline: Attachment = () => {
		if (!data.connection) return
		const online = () => void reconnect()
		window.addEventListener('online', online)
		return () => window.removeEventListener('online', online)
	}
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
		// A request answered 401 `signed-out`: go back to Sign in calmly, once.
		let ended = false
		const stopWatching = onSessionExpired(() => {
			if (ended) return
			ended = true
			void goto(`/sign-in?${SESSION_ENDED_PARAM}`, { invalidateAll: true })
		})
		return () => {
			stopWatching()
			notificationFeed.stop()
			release()
		}
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<div
	{@attach holdSession}
	{@attach retryWhenOnline}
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
			busy={reconnecting}
			onRetry={reconnect}
		/>
	{/if}
	{@render children()}
</div>
