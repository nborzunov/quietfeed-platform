<script lang="ts">
	import { goto } from '$app/navigation'
	import { ScrollArea, Tabs, Tooltip } from 'bits-ui'
	import { PlusIcon } from 'phosphor-svelte'
	import type { TimelineFeed } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import SourceArtwork from '#lib/components/source-artwork.svelte'
	import UnsubscribeMenu from '#lib/components/unsubscribe-menu.svelte'
	import { readerHref, type KindFilter } from '#lib/reader/href.ts'
	import { kindLabel, sourceHost, sourceKind, sourceTitle } from '#lib/reader/text.ts'
	import { primaryButtonClass, tooltipClass } from '#lib/reader/styles.ts'

	let {
		feeds,
		kind,
		source,
		post,
		error,
		busy,
		onAdd,
		onUnsubscribe
	}: {
		feeds: TimelineFeed[]
		kind: KindFilter
		source: string
		post: string
		error: string | null
		busy: boolean
		onAdd: () => void
		onUnsubscribe: (rssLink: string) => void
	} = $props()

	let postFeeds = $derived(feeds.filter((feed) => sourceKind(feed.kind) === 'posts'))
	let videoFeeds = $derived(feeds.filter((feed) => feed.kind === 'video'))
	let podcastFeeds = $derived(feeds.filter((feed) => feed.kind === 'podcast'))
	let counts = $derived({
		all: feeds.length,
		posts: postFeeds.length,
		video: videoFeeds.length,
		podcast: podcastFeeds.length
	})

	function selectKind(next: string) {
		if (next !== 'all' && next !== 'posts' && next !== 'video' && next !== 'podcast') return
		if (next === kind) return
		const current = feeds.find((feed) => feed.rssLink === source)
		const keep = current !== undefined && (next === 'all' || sourceKind(current.kind) === next)
		void goto(
			readerHref({
				kind: next,
				source: keep ? source : undefined,
				post: keep ? post : undefined
			}),
			{ reset: false }
		)
	}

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
		class="flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-sm font-bold text-muted transition-[background-color,color,box-shadow,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-ink active:scale-[0.99] data-[state=active]:bg-reader data-[state=active]:text-ink data-[state=active]:shadow-[0_8px_20px_-14px_rgba(24,24,27,0.32)]"
	>
		<KindIcon kind={value} />
		<span>{label}</span>
		<span class="rounded-full bg-canvas/70 px-1.5 py-0.5 text-xs font-semibold text-muted" aria-hidden="true">{counts[value]}</span>
	</Tabs.Trigger>
{/snippet}

{#snippet rows(list: TimelineFeed[], emptyLabel: string)}
	{#if error}
		<div class="h-full"></div>
	{:else if list.length === 0}
		<div class="px-5 py-14">
			<p class="text-lg font-bold text-ink">{emptyLabel}</p>
			{#if emptyLabel === 'No subscriptions yet'}
				<p class="mt-2 max-w-[28ch] text-base leading-relaxed text-muted">
					Add a YouTube channel, a Spotify show, or an RSS link.
				</p>
				<button type="button" class="{primaryButtonClass} mt-6" onclick={onAdd}>
					<span>Add a subscription</span>
					<span class="grid size-7 place-items-center rounded-full bg-canvas/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5">
						<PlusIcon size={17} weight="regular" aria-hidden="true" />
					</span>
				</button>
			{/if}
		</div>
	{:else}
		<ScrollArea.Root class="h-full">
			<ScrollArea.Viewport class="h-full w-full">
				<ul class="grid gap-1.5 px-3 py-2">
					{#each list as feed, index (feed.rssLink)}
						<li
							class={[
								'motion-rise relative flex items-stretch border-b border-line/55 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
								feed.rssLink === source
									? 'bg-accent-soft/55'
									: 'hover:bg-hover'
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
								<SourceArtwork
									imageUrl={feed.imageUrl}
									kind={feed.kind}
								/>
								<span class="min-w-0">
									<span class="flex min-w-0 items-center gap-2">
										<span class="min-w-0 flex-1 truncate text-base font-bold text-ink">
											{sourceTitle(feed.feedTitle, feed.rssLink)}
										</span>
										{#if feed.unreadCount > 0}
											<span class="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold leading-5 text-accent">
												{feed.unreadCount}
											</span>
										{/if}
									</span>
									<span class="mt-1 block min-w-0 truncate text-sm text-muted">{sourceHost(feed.rssLink)}</span>
								</span>
							</div>
							<div class="relative z-10 flex items-center pr-2">
								<UnsubscribeMenu
									disabled={busy}
									sourceName={sourceTitle(feed.feedTitle, feed.rssLink)}
									label="Subscription actions for {sourceTitle(feed.feedTitle, feed.rssLink)}"
									onUnsubscribe={() => onUnsubscribe(feed.rssLink)}
								/>
							</div>
						</li>
					{/each}
				</ul>
			</ScrollArea.Viewport>
			<ScrollArea.Scrollbar orientation="vertical" class="flex w-2 touch-none p-0.5 select-none">
				<ScrollArea.Thumb class="flex-1 rounded-full bg-faint" />
			</ScrollArea.Scrollbar>
		</ScrollArea.Root>
	{/if}
{/snippet}

<Tooltip.Provider delayDuration={280}>
<Tabs.Root value={kind} onValueChange={selectKind} class="flex h-full min-h-0 flex-col">
	<header class="shrink-0 px-4 pt-5 pb-4">
		<div class="flex items-center justify-between gap-3">
			{#if source}
				<p class="text-xl font-bold text-ink">Subscriptions</p>
			{:else}
				<h1 class="text-xl font-bold text-ink">Subscriptions</h1>
			{/if}
			<Tooltip.Root>
				<Tooltip.Trigger
					class="grid size-11 place-items-center rounded-xl text-muted transition-[background-color,color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-hover hover:text-ink active:scale-[0.98]"
					aria-label="Add a subscription"
					onclick={onAdd}
				>
					<PlusIcon size={20} weight="regular" aria-hidden="true" />
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content side="bottom" sideOffset={8} class={tooltipClass}>Add a subscription</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>
		</div>
		<Tabs.List class="mt-4 grid grid-cols-2 gap-1 rounded-[1.25rem] bg-sunken p-1" aria-label="Filter subscriptions by type">
			{@render tab('all', 'All')}
			{@render tab('posts', 'Posts')}
			{@render tab('video', 'Video')}
			{@render tab('podcast', 'Podcast')}
		</Tabs.List>
		{#if error}
			<p class="mt-4 rounded-xl bg-accent-soft px-3 py-2 text-base text-accent" role="status">{error}</p>
		{/if}
	</header>

	<Tabs.Content value="all" class="min-h-0 flex-1">
		{@render rows(feeds, 'No subscriptions yet')}
	</Tabs.Content>
	<Tabs.Content value="posts" class="min-h-0 flex-1">
		{@render rows(postFeeds, 'No post subscriptions')}
	</Tabs.Content>
	<Tabs.Content value="video" class="min-h-0 flex-1">
		{@render rows(videoFeeds, 'No video subscriptions')}
	</Tabs.Content>
	<Tabs.Content value="podcast" class="min-h-0 flex-1">
		{@render rows(podcastFeeds, 'No podcast subscriptions')}
	</Tabs.Content>
</Tabs.Root>
</Tooltip.Provider>
