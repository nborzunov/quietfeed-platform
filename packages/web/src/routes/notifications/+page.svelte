<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowLeftIcon } from 'phosphor-svelte'
	import FeedPanel from '#lib/components/notifications/feed-panel.svelte'
	import MarkAllDialog from '#lib/components/notifications/mark-all-dialog.svelte'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import { iconButtonClass } from '#lib/reader/styles.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
	let now = $state(Date.now())
</script>

<svelte:head>
	<title>{m.notifyFeed.title} {m.pageTitleSuffix}</title>
</svelte:head>

{#if data.account}
	<main
		id="reader"
		tabindex="-1"
		class="mx-auto h-dvh max-w-2xl bg-reader outline-none md:border-x md:border-line"
	>
		<FeedPanel
			feed={$notificationFeed}
			heading="h1"
			{now}
			onOpen={(item) => void notificationFeed.open(item)}
			onMarkAll={() => notificationFeed.requestMarkAll()}
			onLoadMore={() => notificationFeed.loadMore()}
			onRetry={() => notificationFeed.retry()}
		>
			{#snippet lead()}
				<a
					href="/"
					class={iconButtonClass}
					aria-label={m.notifyFeed.backToSubscriptions}
				>
					<ArrowLeftIcon size={22} aria-hidden="true" />
				</a>
			{/snippet}
		</FeedPanel>
	</main>
	<MarkAllDialog
		open={$notificationFeed.confirmingMarkAll}
		count={$notificationFeed.unreadCount}
		onCancel={notificationFeed.cancelMarkAll}
		onConfirm={() => void notificationFeed.markAllRead()}
	/>
{:else}
	<main id="reader" tabindex="-1" class="grid min-h-dvh place-items-center">
		<a href="/sign-in" class="text-base font-bold text-accent underline">
			{m.signIn}
		</a>
	</main>
{/if}
