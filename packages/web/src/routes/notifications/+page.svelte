<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowLeftIcon } from 'phosphor-svelte'
	import AppShell from '#lib/components/app-shell.svelte'
	import FeedPanel from '#lib/components/notifications/feed-panel.svelte'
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
	<AppShell account={data.account}>
		<main
			id="reader"
			tabindex="-1"
			class="mx-auto h-full max-w-2xl bg-reader outline-none md:border-x md:border-line"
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
	</AppShell>
	<!-- Mark all read confirms in the rail bell's dialog, which follows the shared feed. -->
{:else}
	<main id="reader" tabindex="-1" class="grid min-h-dvh place-items-center">
		<a href="/sign-in" class="text-base font-bold text-accent underline">
			{m.signIn}
		</a>
	</main>
{/if}
