<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import TooltipContent from '#lib/components/tooltip-content.svelte'
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import type { Snippet } from 'svelte'
	import { ScrollArea, Tabs, Tooltip } from 'bits-ui'
	import CountBadge from '#lib/components/count-badge.svelte'
	import {
		BellIcon,
		ClockCounterClockwiseIcon,
		PlusIcon,
	} from 'phosphor-svelte'
	import type { TimelineFeed } from '#lib/api.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import SourceArtwork from '#lib/components/source-artwork.svelte'
	import SourceRowActions from '#lib/components/notifications/source-row-actions.svelte'
	import { readerHref, type KindFilter } from '#lib/reader/href.ts'
	import {
		kindLabel,
		sourceHost,
		sourceKind,
		sourceTitle,
	} from '#lib/reader/text.ts'
	import { primaryButtonClass, segmentTabClass } from '#lib/reader/styles.ts'

	let {
		feeds,
		kind,
		source,
		onSelectKind,
		error,
		busy,
		onAdd,
		onUnsubscribe,
		emailEnabled,
		onNotify,
		toolbar,
		totalCount,
		notificationUnread,
	}: {
		/** Unread Notifications; shown on the mobile header bell. */
		notificationUnread: number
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
		emailEnabled: boolean
		onNotify: (
			rssLink: string,
			change: { notify?: boolean; email?: boolean },
		) => void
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
		return m.subscriptionCount(count)
	}

	function sourceLinkLabel(feed: TimelineFeed): string {
		const label = m.openSubscription(
			kindLabel(feed.kind),
			sourceTitle(feed.feedTitle, feed.rssLink),
		)
		const counted =
			feed.unreadCount > 0 ? m.unreadCount(label, feed.unreadCount) : label
		return feed.notify ? `${counted}, ${m.notify.notificationsOn}` : counted
	}
</script>

{#snippet tab(value: KindFilter, label: string)}
	<Tabs.Trigger
		{value}
		aria-label="{label}: {sourceCountLabel(counts[value])}"
		class="flex min-h-10 items-center justify-center gap-1 rounded-lg px-1 py-2 text-xs font-semibold {segmentTabClass}"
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
					? m.noMatchingSubscriptions
					: emptyLabel}
				description={totalCount > 0 && feeds.length === 0
					? m.tryAnotherSearchOrClearYourFilters
					: m.addAYouTubeChannelASpotifyShowOrAnRSSLink}
			>
				{#if !(totalCount > 0 && feeds.length === 0)}
					<button type="button" class={primaryButtonClass} onclick={onAdd}>
						{m.addASubscription}<ButtonIcon>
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
										{#if feed.notify}
											<BellIcon
												size={16}
												weight="fill"
												class="shrink-0 text-accent"
												aria-hidden="true"
											/>
										{/if}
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
								<SourceRowActions
									disabled={busy}
									sourceName={sourceTitle(feed.feedTitle, feed.rssLink)}
									label={m.subscriptionActionsFor(
										sourceTitle(feed.feedTitle, feed.rssLink),
									)}
									notify={feed.notify}
									email={feed.notifyEmail}
									{emailEnabled}
									onNotifyChange={(change) => onNotify(feed.rssLink, change)}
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
					<p class="text-xl font-bold text-ink">{m.subscriptions}</p>
				{:else}
					<h1 class="text-xl font-bold text-ink">{m.subscriptions}</h1>
				{/if}
				<div class="flex items-center gap-1">
					<a
						href="/notifications"
						class="relative grid size-11 place-items-center rounded-xl text-muted transition-[background-color,color,transform] duration-(--duration-control) ease-control hover:bg-hover hover:text-ink active:scale-[0.98] md:hidden"
						aria-label={m.notifyFeed.bell(notificationUnread)}
						data-mobile-bell
					>
						<BellIcon size={22} weight="regular" aria-hidden="true" />
						<CountBadge
							count={notificationUnread}
							label={m.unreadPosts(notificationUnread)}
							tooltip={false}
							class="absolute top-0 right-0 ring-2 ring-canvas"
						/>
					</a>
					<Tooltip.Root>
						<Tooltip.Trigger
							class="grid size-11 place-items-center rounded-xl text-muted transition-[background-color,color,transform] duration-(--duration-control) ease-control hover:bg-hover hover:text-ink active:scale-[0.98]"
							aria-label={m.addASubscription}
							onclick={onAdd}
						>
							<PlusIcon size={20} weight="regular" aria-hidden="true" />
						</Tooltip.Trigger>
						<TooltipContent side="bottom">{m.addASubscription}</TooltipContent>
					</Tooltip.Root>
				</div>
			</div>
			{#if totalCount > 0 || error}
				<Tabs.List
					class="mt-4 grid grid-cols-4 gap-0.5 rounded-xl bg-sunken/60 p-1"
					aria-label={m.filterSubscriptionsByKind}
				>
					{@render tab('all', m.all)}
					{@render tab('posts', m.posts)}
					{@render tab('video', m.video)}
					{@render tab('podcast', m.podcast)}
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
				{@render rows(feeds, m.noSubscriptionsYet)}
			</div>
		{:else}
			<Tabs.Content value="all" class="min-h-0 flex-1">
				{@render rows(feeds, m.noSubscriptionsYet)}
			</Tabs.Content>
			<Tabs.Content value="posts" class="min-h-0 flex-1">
				{@render rows(
					postFeeds,
					totalCount === 0 ? m.noSubscriptionsYet : m.noPostSubscriptions,
				)}
			</Tabs.Content>
			<Tabs.Content value="video" class="min-h-0 flex-1">
				{@render rows(
					videoFeeds,
					totalCount === 0 ? m.noSubscriptionsYet : m.noVideoSubscriptions,
				)}
			</Tabs.Content>
			<Tabs.Content value="podcast" class="min-h-0 flex-1">
				{@render rows(
					podcastFeeds,
					totalCount === 0 ? m.noSubscriptionsYet : m.noPodcastSubscriptions,
				)}
			</Tabs.Content>
		{/if}
		{#if totalCount > 0}
			<footer class="shrink-0 border-t border-line/70 px-3 py-1.5">
				<a
					href="/digests"
					class="flex min-h-11 items-center gap-2.5 rounded-xl px-2 text-sm font-semibold text-muted transition-colors duration-(--duration-control) ease-control hover:bg-hover hover:text-ink"
				>
					<ClockCounterClockwiseIcon size={18} aria-hidden="true" />
					{m.digests.history}
				</a>
			</footer>
		{/if}
	</Tabs.Root>
</Tooltip.Provider>
