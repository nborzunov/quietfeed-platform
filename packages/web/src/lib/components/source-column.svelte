<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import Tip from '#lib/components/tip.svelte'
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import type { Snippet } from 'svelte'
	import { ScrollArea, Tabs } from 'bits-ui'
	import CountBadge from '#lib/components/count-badge.svelte'
	import { BellIcon, PlusIcon, TrayIcon } from 'phosphor-svelte'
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
	import LoadError from '#lib/components/load-error.svelte'
	import { sourceArtworkUrl } from '#lib/reader/media.ts'
	import { formatCount } from '#lib/reader/count.ts'

	let {
		feeds,
		kind,
		source,
		onSelectKind,
		error,
		busy,
		onRetry,
		onAdd,
		onUnsubscribe,
		emailEnabled,
		onNotify,
		toolbar,
		totalCount,
		notificationUnread,
		unreadTotal,
		newPostsOpen,
		primary,
	}: {
		/** Unread Posts across active Subscriptions, on the New posts control. */
		unreadTotal: number
		/** New posts is the open Post list: its control looks selected. */
		newPostsOpen: boolean
		/** The column is the page's main view (mobile Subscriptions list, empty library). */
		primary: boolean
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
		/** Loads the Subscriptions again after `error`. */
		onRetry: () => void
		onAdd: () => void
		onUnsubscribe: (rssLink: string) => void
		emailEnabled: boolean
		onNotify: (
			rssLink: string,
			change: { notify?: boolean; email?: boolean },
		) => void
	} = $props()

	const kindOrder: KindFilter[] = ['all', 'posts', 'video', 'podcast']
	/** Which side the next Kind list slides in from: 1 right, -1 left. */
	let kindShift = $state(0)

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
		<EmptyState
			class="grid h-full place-items-center overflow-y-auto"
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
	{:else}
		<ScrollArea.Root class="h-full">
			<ScrollArea.Viewport class="h-full w-full">
				<ul class="grid gap-1 px-3 py-2">
					{#each list as feed, index (feed.rssLink)}
						{@const name = sourceTitle(feed.feedTitle, feed.rssLink)}
						{@const unread = feed.unreadCount > 0}
						<li
							class={[
								'reveal-row motion-rise relative flex items-stretch rounded-2xl transition-colors duration-(--duration-control) ease-control',
								feed.rssLink === source
									? 'bg-accent-soft/65'
									: 'hover:bg-hover',
							]}
							style:--i={index}
						>
							<a
								class="absolute inset-0 z-0 rounded-2xl"
								href={readerHref({ kind, source: feed.rssLink })}
								aria-current={feed.rssLink === source ? 'page' : undefined}
								aria-label={sourceLinkLabel(feed)}
							></a>
							<div
								class="pointer-events-none relative z-0 grid min-h-[4.5rem] min-w-0 flex-1 grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-3 py-3 pl-3"
								aria-hidden="true"
							>
								<SourceArtwork imageUrl={feed.imageUrl} kind={feed.kind} />
								<span class="min-w-0">
									<span
										class={[
											'block truncate text-base',
											unread
												? 'font-bold text-ink'
												: 'font-semibold text-muted',
										]}
									>
										{name}
									</span>
									<span
										class="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-muted"
									>
										{#if sourceArtworkUrl(feed.imageUrl, feed.kind)}
											<KindIcon kind={feed.kind} size={14} />
										{/if}
										<span class="truncate">{sourceHost(feed.rssLink)}</span>
									</span>
								</span>
							</div>
							<div
								class="pointer-events-none relative z-0 flex shrink-0 items-center gap-2 pl-2"
								aria-hidden="true"
							>
								{#if feed.notify}
									<BellIcon size={16} weight="fill" class="text-accent" />
								{/if}
								{#if unread}
									<span class="text-sm font-bold text-accent tabular-nums">
										{formatCount(feed.unreadCount)}
									</span>
								{/if}
							</div>
							<div
								class="reveal-actions relative z-10 flex items-center pr-1.5"
							>
								<SourceRowActions
									disabled={busy}
									sourceName={name}
									label={m.subscriptionActionsFor(name)}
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

<Tabs.Root
	value={kind}
	onValueChange={(next) => {
		kindShift =
			kindOrder.indexOf(next as KindFilter) > kindOrder.indexOf(kind) ? 1 : -1
		onSelectKind(next)
	}}
	style="--kind-shift: {kindShift}"
	class="flex h-full min-h-0 flex-col"
>
	<header class="shrink-0 border-b border-line/70 px-4 pt-5 pb-3">
		<div class="flex items-center justify-between gap-3">
			{#if primary}
				<h1 class="text-xl font-bold text-ink">{m.subscriptions}</h1>
			{:else}
				<p class="text-xl font-bold text-ink">{m.subscriptions}</p>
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
				<Tip content={m.newPosts} side="bottom">
					{#snippet trigger({ props })}<a
							{...props}
							href={readerHref({ kind })}
							class={[
								'relative grid size-11 place-items-center rounded-xl transition-[background-color,color,transform] duration-(--duration-control) ease-control active:scale-[0.98]',
								newPostsOpen
									? 'bg-accent-soft text-accent'
									: 'text-muted hover:bg-hover hover:text-ink',
							]}
							aria-label={unreadTotal > 0
								? m.newPostsWithUnread(unreadTotal)
								: m.newPosts}
							aria-current={newPostsOpen ? 'page' : undefined}
							data-new-posts-control
						>
							<TrayIcon
								size={21}
								weight={newPostsOpen ? 'fill' : 'regular'}
								aria-hidden="true"
							/>
							<CountBadge
								count={unreadTotal}
								label={m.unreadPosts(unreadTotal)}
								tooltip={false}
								class="absolute top-0 right-0 ring-2 ring-canvas"
							/>
						</a>{/snippet}
				</Tip>
				<Tip content={m.addASubscription} side="bottom">
					{#snippet trigger({ props })}<button
							{...props}
							type="button"
							class="grid size-11 place-items-center rounded-xl text-muted transition-[background-color,color,transform] duration-(--duration-control) ease-control hover:bg-hover hover:text-ink active:scale-[0.98]"
							aria-label={m.addASubscription}
							onclick={onAdd}
						>
							<PlusIcon size={20} weight="regular" aria-hidden="true" />
						</button>{/snippet}
				</Tip>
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
			<LoadError class="mt-4" message={error} {busy} {onRetry} />
		{/if}
	</header>

	{#if totalCount === 0 && !error}
		<div class="min-h-0 flex-1">
			{@render rows(feeds, m.noSubscriptionsYet)}
		</div>
	{:else}
		<Tabs.Content value="all" class="kind-panel min-h-0 flex-1">
			{@render rows(feeds, m.noSubscriptionsYet)}
		</Tabs.Content>
		<Tabs.Content value="posts" class="kind-panel min-h-0 flex-1">
			{@render rows(
				postFeeds,
				totalCount === 0 ? m.noSubscriptionsYet : m.noPostSubscriptions,
			)}
		</Tabs.Content>
		<Tabs.Content value="video" class="kind-panel min-h-0 flex-1">
			{@render rows(
				videoFeeds,
				totalCount === 0 ? m.noSubscriptionsYet : m.noVideoSubscriptions,
			)}
		</Tabs.Content>
		<Tabs.Content value="podcast" class="kind-panel min-h-0 flex-1">
			{@render rows(
				podcastFeeds,
				totalCount === 0 ? m.noSubscriptionsYet : m.noPodcastSubscriptions,
			)}
		</Tabs.Content>
	{/if}
</Tabs.Root>
