<script lang="ts">
	import TooltipContent from '#lib/components/tooltip-content.svelte'
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import type { Snippet } from 'svelte'
	import { ScrollArea, Tabs, Tooltip } from 'bits-ui'
	import { PlusIcon } from 'phosphor-svelte'
	import type { TimelineFeed } from '#lib/api.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import SourceArtwork from '#lib/components/source-artwork.svelte'
	import UnsubscribeMenu from '#lib/components/unsubscribe-menu.svelte'
	import { readerHref, type KindFilter } from '#lib/reader/href.ts'
	import {
		kindLabel,
		sourceHost,
		sourceKind,
		sourceTitle,
	} from '#lib/reader/text.ts'
	import { primaryButtonClass } from '#lib/reader/styles.ts'

	let {
		feeds,
		kind,
		source,
		onSelectKind,
		error,
		busy,
		onAdd,
		onUnsubscribe,
		toolbar,
		totalCount,
	}: {
		toolbar: Snippet
		totalCount: number
		feeds: TimelineFeed[]
		kind: KindFilter
		source: string
		onSelectKind: (kind: string) => void
		error: string | null
		busy: boolean
		onAdd: () => void
		onUnsubscribe: (rssLink: string) => void
	} = $props()

	let postFeeds = $derived(
		feeds.filter((feed) => sourceKind(feed.kind) === 'posts'),
	)
	let videoFeeds = $derived(feeds.filter((feed) => feed.kind === 'video'))
	let podcastFeeds = $derived(feeds.filter((feed) => feed.kind === 'podcast'))
	let counts = $derived({
		all: feeds.length,
		posts: postFeeds.length,
		video: videoFeeds.length,
		podcast: podcastFeeds.length,
	})

	function sourceCountLabel(count: number): string {
		return `${count} ${count === 1 ? 'subscription' : 'subscriptions'}`
	}

	function sourceLinkLabel(feed: TimelineFeed): string {
		const label = `Open ${kindLabel(feed.kind)} subscription: ${sourceTitle(feed.feedTitle, feed.rssLink)}`
		return feed.unreadCount > 0 ? `${label}, ${feed.unreadCount} unread` : label
	}
</script>

{#snippet tab(value: KindFilter, label: string)}
	<Tabs.Trigger
		{value}
		aria-label="{label}: {sourceCountLabel(counts[value])}"
		class="flex min-h-10 items-center justify-center gap-1 rounded-lg px-1 py-2 text-xs font-semibold text-muted transition-[background-color,color,box-shadow,transform] duration-(--duration-control) ease-control hover:text-ink active:scale-[0.99] data-[state=active]:bg-reader data-[state=active]:text-ink data-[state=active]:shadow-[0_8px_20px_-14px_rgba(24,24,27,0.32)]"
	>
		<KindIcon kind={value} size={15} />
		<span>{label}</span>
	</Tabs.Trigger>
{/snippet}

{#snippet rows(list: TimelineFeed[], emptyLabel: string)}
	{#if error}
		<div class="h-full"></div>
	{:else if list.length === 0}
		<div class="grid h-full place-items-center overflow-y-auto">
			<EmptyState
				illustration={totalCount > 0 && feeds.length === 0
					? 'search'
					: 'subscriptions'}
				title={totalCount > 0 && feeds.length === 0
					? 'No matching subscriptions'
					: emptyLabel}
				description={totalCount > 0 && feeds.length === 0
					? 'Try another search or clear your filters.'
					: 'Add a YouTube channel, a Spotify show, or an RSS link.'}
			>
				{#if !(totalCount > 0 && feeds.length === 0)}
					<button type="button" class={primaryButtonClass} onclick={onAdd}>
						Add a subscription<ButtonIcon>
							<PlusIcon size={17} aria-hidden="true" />
						</ButtonIcon>
					</button>
				{/if}
			</EmptyState>
		</div>
	{:else}
		<ScrollArea.Root class="h-full">
			<ScrollArea.Viewport class="h-full w-full">
				<ul class="grid gap-1.5 px-3 py-2">
					{#each list as feed, index (feed.rssLink)}
						<li
							class={[
								'motion-rise relative flex items-stretch border-b border-line/55 transition-colors duration-(--duration-control) ease-control',
								feed.rssLink === source
									? 'bg-accent-soft/55'
									: 'hover:bg-hover',
							]}
							style:--i={index}
						>
							<a
								class="absolute inset-0 z-0"
								href={readerHref({ kind, source: feed.rssLink })}
								aria-current={feed.rssLink === source ? 'page' : undefined}
								aria-label={sourceLinkLabel(feed)}
							></a>
							<div
								class="pointer-events-none relative z-0 grid min-h-[4.5rem] min-w-0 flex-1 grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-3 px-4 py-3"
								aria-hidden="true"
							>
								<SourceArtwork imageUrl={feed.imageUrl} kind={feed.kind} />
								<span class="min-w-0">
									<span class="flex min-w-0 items-center gap-2">
										<span
											class="min-w-0 flex-1 truncate text-base font-bold text-ink"
										>
											{sourceTitle(feed.feedTitle, feed.rssLink)}
										</span>
										{#if feed.unreadCount > 0}
											<span
												class="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold leading-5 text-accent"
											>
												{feed.unreadCount}
											</span>
										{/if}
									</span>
									<span
										class="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-muted"
									>
										<KindIcon kind={feed.kind} size={14} />
										<span class="truncate">{sourceHost(feed.rssLink)}</span>
									</span>
								</span>
							</div>
							<div class="relative z-10 flex items-center pr-2">
								<UnsubscribeMenu
									disabled={busy}
									sourceName={sourceTitle(feed.feedTitle, feed.rssLink)}
									label="Subscription actions for {sourceTitle(
										feed.feedTitle,
										feed.rssLink,
									)}"
									onUnsubscribe={() => onUnsubscribe(feed.rssLink)}
								/>
							</div>
						</li>
					{/each}
				</ul>
			</ScrollArea.Viewport>
			<ScrollArea.Scrollbar
				orientation="vertical"
				class="flex w-2 touch-none p-0.5 select-none"
			>
				<ScrollArea.Thumb class="flex-1 rounded-full bg-faint" />
			</ScrollArea.Scrollbar>
		</ScrollArea.Root>
	{/if}
{/snippet}

<Tooltip.Provider delayDuration={280}>
	<Tabs.Root
		value={kind}
		onValueChange={onSelectKind}
		class="flex h-full min-h-0 flex-col"
	>
		<header class="shrink-0 border-b border-line/70 px-4 pt-5 pb-3">
			<div class="flex items-center justify-between gap-3">
				{#if source}
					<p class="text-xl font-bold text-ink">Subscriptions</p>
				{:else}
					<h1 class="text-xl font-bold text-ink">Subscriptions</h1>
				{/if}
				<Tooltip.Root>
					<Tooltip.Trigger
						class="grid size-11 place-items-center rounded-xl text-muted transition-[background-color,color,transform] duration-(--duration-control) ease-control hover:bg-hover hover:text-ink active:scale-[0.98]"
						aria-label="Add a subscription"
						onclick={onAdd}
					>
						<PlusIcon size={20} weight="regular" aria-hidden="true" />
					</Tooltip.Trigger>
					<TooltipContent side="bottom">Add a subscription</TooltipContent>
				</Tooltip.Root>
			</div>
			{#if totalCount > 0 || error}
				<Tabs.List
					class="mt-4 grid grid-cols-4 gap-0.5 rounded-xl bg-sunken/60 p-1"
					aria-label="Filter subscriptions by Kind"
				>
					{@render tab('all', 'All')}
					{@render tab('posts', 'Posts')}
					{@render tab('video', 'Video')}
					{@render tab('podcast', 'Podcast')}
				</Tabs.List>
				{@render toolbar()}
			{/if}
			{#if error}
				<p
					class="mt-4 rounded-xl bg-accent-soft px-3 py-2 text-base text-accent"
					role="status"
				>
					{error}
				</p>
			{/if}
		</header>

		{#if totalCount === 0 && !error}
			<div class="min-h-0 flex-1">
				{@render rows(feeds, 'No subscriptions yet')}
			</div>
		{:else}
			<Tabs.Content value="all" class="min-h-0 flex-1">
				{@render rows(feeds, 'No subscriptions yet')}
			</Tabs.Content>
			<Tabs.Content value="posts" class="min-h-0 flex-1">
				{@render rows(
					postFeeds,
					totalCount === 0 ? 'No subscriptions yet' : 'No post subscriptions',
				)}
			</Tabs.Content>
			<Tabs.Content value="video" class="min-h-0 flex-1">
				{@render rows(
					videoFeeds,
					totalCount === 0 ? 'No subscriptions yet' : 'No video subscriptions',
				)}
			</Tabs.Content>
			<Tabs.Content value="podcast" class="min-h-0 flex-1">
				{@render rows(
					podcastFeeds,
					totalCount === 0
						? 'No subscriptions yet'
						: 'No podcast subscriptions',
				)}
			</Tabs.Content>
		{/if}
	</Tabs.Root>
</Tooltip.Provider>
