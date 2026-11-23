<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import favicon from '#lib/assets/favicon.svg'
	import type { Attachment } from 'svelte/attachments'
	import type { LayoutProps } from './$types'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import { sharedRealtime } from '#lib/realtime/state.ts'
	import './layout.css'

	let { data, children }: LayoutProps = $props()
	let accountId = $derived(data.account?.id)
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
		return () => {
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
	class="min-h-[100dvh] bg-canvas text-ink antialiased"
>
	<a
		href="#reader"
		class="skip-link rounded-xl bg-ink px-3 py-2 text-base font-bold text-canvas"
	>
		{m.skipToContent}
	</a>
	{#if data.apiDown}
		<p class="bg-accent-soft px-4 py-2 text-base text-accent" role="status">
			{m.theAPIIsNotRunning}
		</p>
	{/if}
	{@render children()}
</div>
