<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import type { Snippet } from 'svelte'
	import { CheckIcon, GearIcon } from 'phosphor-svelte'
	import type { NotificationItem } from '#lib/api.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import FeedItem from './feed-item.svelte'
	import type { NotificationFeedState } from '#lib/notifications/feed.ts'
	import {
		iconButtonClass,
		quietButtonClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'

	/** The Notification feed: header actions, rows, paging, empty/error states and footer. Used by the bell panel and the full page. */
	let {
		feed,
		heading,
		now,
		lead,
		onOpen,
		onMarkAll,
		onLoadMore,
		onRetry,
	}: {
		feed: NotificationFeedState
		heading: 'h1' | 'h2'
		now: number
		/** Leading header control, e.g. a back link on the full page. */
		lead?: Snippet
		onOpen: (item: NotificationItem) => void
		onMarkAll: () => void
		onLoadMore: () => void
		onRetry: () => void
	} = $props()
</script>

<div class="flex h-full min-h-0 flex-col">
	<header
		class="flex shrink-0 items-center gap-2 border-b border-line/70 px-4 py-3"
	>
		{#if lead}{@render lead()}{/if}
		<svelte:element
			this={heading}
			class="min-w-0 flex-1 truncate text-xl font-bold text-ink"
		>
			{m.notifyFeed.title}
		</svelte:element>
		<button
			type="button"
			class={textButtonClass}
			disabled={feed.unreadCount === 0 || feed.markingAll}
			onclick={onMarkAll}
		>
			<CheckIcon size={16} class="mr-1" aria-hidden="true" />{m.notifyFeed
				.markAllRead}
		</button>
		<a
			href="/settings?tab=notifications"
			class={iconButtonClass}
			aria-label={m.notifyFeed.settings}
		>
			<GearIcon size={22} aria-hidden="true" />
		</a>
	</header>
	{#if feed.message && feed.status === 'ready'}
		<p
			class="shrink-0 bg-accent-soft px-4 py-2 text-sm text-accent"
			role="status"
		>
			{feed.message}
		</p>
	{/if}
	<div class="min-h-0 flex-1 overflow-y-auto" data-feed-scroll>
		{#if feed.status === 'idle' || feed.status === 'loading'}
			<p class="sr-only" role="status">{m.notifyFeed.loading}</p>
			<div aria-hidden="true">
				{#each [0, 1, 2, 3] as index (index)}
					<div class="motion-rise flex gap-3 px-4 py-3" style:--i={index}>
						<div class="size-12 rounded-xl bg-sunken"></div>
						<div class="grid flex-1 content-center gap-2">
							<div class="h-4 w-4/5 rounded-full bg-hover"></div>
							<div class="h-3 w-2/5 rounded-full bg-sunken"></div>
						</div>
					</div>
				{/each}
			</div>
		{:else if feed.status === 'error'}
			<div class="grid justify-items-center gap-3 px-5 py-8 text-center">
				<p class="text-base text-muted" role="status">{feed.message}</p>
				<button type="button" class={quietButtonClass} onclick={onRetry}>
					{m.notifyFeed.retry}
				</button>
			</div>
		{:else if feed.items.length === 0}
			<EmptyState
				illustration="notifications"
				title={m.notifyFeed.emptyTitle}
				description={m.notifyFeed.emptyDescription}
			/>
		{:else}
			<ul>
				{#each feed.items as item (item.notificationId)}
					<li><FeedItem {item} {now} {onOpen} /></li>
				{/each}
			</ul>
			{#if feed.nextCursor}
				<div class="grid justify-items-center gap-2 px-4 py-4">
					{#if feed.loadMoreFailed}
						<p class="text-sm text-muted" role="status">
							{m.notifyFeed.loadMoreFailed}
						</p>
					{/if}
					<button
						type="button"
						class={quietButtonClass}
						disabled={feed.loadingMore}
						onclick={onLoadMore}
					>
						{feed.loadingMore
							? m.notifyFeed.loadingMore
							: m.notifyFeed.loadMore}
					</button>
				</div>
			{/if}
		{/if}
	</div>
	<footer class="shrink-0 border-t border-line/70 px-4">
		<a href="/digests" class="{textButtonClass} w-full justify-center">
			{m.notifyFeed.digestHistory}
		</a>
	</footer>
</div>
