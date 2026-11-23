<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import type { Snippet } from 'svelte'
	import { quietButtonClass } from '#lib/reader/styles.ts'
	import PostRow from '#lib/components/post-row.svelte'
	import { ScrollArea } from 'bits-ui'
	import { ArrowLeftIcon } from 'phosphor-svelte'
	import type { FeedItem, SourceKind } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import SourceBell from '#lib/components/notifications/source-bell.svelte'
	import UnsubscribeMenu from '#lib/components/unsubscribe-menu.svelte'
	import { readerHref, type KindFilter } from '#lib/reader/href.ts'
	import { kindLabel, postCountLabel } from '#lib/reader/text.ts'

	let {
		onRetry,
		items,
		podcastArtwork,
		sourceName,
		sourceKind,
		sourceLink,
		kind,
		selectedPostId,
		error,
		busy,
		onToggle,
		onCollection,
		heading,
		showBack,
		onUnsubscribe,
		notify,
		notifyEmail,
		emailEnabled,
		onNotify,
		toolbar,
		status,
		totalCount,
	}: {
		onRetry: () => void
		toolbar: Snippet
		status: Snippet
		totalCount: number
		items: FeedItem[]
		podcastArtwork?: string
		sourceName: string
		sourceKind: SourceKind | undefined
		sourceLink: string
		kind: KindFilter
		selectedPostId: string
		error: string | null
		busy: boolean
		onCollection: (postId: string, collection: 'favorite' | 'later') => void
		onToggle: (postId: string) => void
		heading: 'h1' | 'h2'
		showBack: boolean
		onUnsubscribe: () => void
		notify: boolean
		notifyEmail: boolean
		emailEnabled: boolean
		onNotify: (change: { notify?: boolean; email?: boolean }) => void
	} = $props()
</script>

<div class="flex h-full min-h-0 flex-col">
	<header class="shrink-0 border-b border-line/70 px-4 pt-5 pb-3 md:px-5">
		<div class="flex items-start justify-between gap-3">
			{#if showBack}
				<a
					href={readerHref({ kind })}
					class="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-hover hover:text-ink md:hidden"
					aria-label={m.backToSubscriptionList}
				>
					<ArrowLeftIcon size={19} aria-hidden="true" />
				</a>
			{/if}
			<div class="min-w-0 flex-1">
				<svelte:element
					this={heading}
					class="flex min-w-0 items-center gap-2 text-xl font-bold text-ink"
				>
					{#if sourceLink !== 'favorite' && sourceLink !== 'later'}<span
							class="text-muted"
						>
							<KindIcon kind={sourceKind} />
						</span>{/if}
					{#if sourceLink !== 'favorite' && sourceLink !== 'later'}<span
							class="sr-only"
						>
							{kindLabel(sourceKind)}
						</span>{/if}
					<span class="truncate">{sourceName}</span>
				</svelte:element>
				{#if !error}
					<p class="mt-1 text-sm text-muted">
						{items.length !== totalCount
							? m.filteredCount(items.length, postCountLabel(totalCount))
							: postCountLabel(items.length)}
					</p>
				{/if}
			</div>
			{#if sourceLink !== 'favorite' && sourceLink !== 'later'}
				<div class="flex shrink-0 items-center">
					<SourceBell
						{sourceName}
						{notify}
						email={notifyEmail}
						{emailEnabled}
						disabled={busy}
						onChange={onNotify}
					/>
					<UnsubscribeMenu
						disabled={busy}
						label={m.unsubscribeSource(sourceName)}
						{sourceName}
						{onUnsubscribe}
					/>
				</div>
			{/if}
		</div>
		{@render status()}
		{@render toolbar()}
	</header>

	{#if error}
		<div class="px-4 py-6 md:px-6" aria-busy={busy}>
			<p class="text-base text-accent" role="status">{error}</p>
			<button class="{quietButtonClass} mt-3" disabled={busy} onclick={onRetry}>
				{busy ? m.retrying : m.retry}
			</button>
		</div>
	{:else if items.length === 0}
		<div class="min-h-0 flex-1 overflow-y-auto">
			<EmptyState
				illustration={totalCount > 0
					? 'search'
					: sourceLink === 'favorite'
						? 'favorites'
						: sourceLink === 'later'
							? 'later'
							: 'posts'}
				title={totalCount > 0
					? m.noMatchingPosts
					: sourceLink === 'favorite'
						? m.noFavoritesYet
						: sourceLink === 'later'
							? m.nothingSavedForLater
							: m.noPostsYet}
				description={totalCount > 0
					? m.noPostsMatchThisViewTryClearingYourSearchOrFilters
					: sourceLink === 'favorite'
						? m.addAPostToFavoritesFromItsOptionsMenu
						: sourceLink === 'later'
							? m.saveAPostForLaterFromItsOptionsMenu
							: m.thisSubscriptionHasNoPostsYet}
			/>
		</div>
	{:else}
		<ScrollArea.Root class="min-h-0 flex-1">
			<ScrollArea.Viewport class="h-full w-full">
				<ul class="px-3 py-2">
					{#each items as item, index (item.postId)}
						<PostRow
							{item}
							{index}
							href={readerHref({
								kind,
								source: sourceLink,
								post: item.postId,
							})}
							selected={item.postId === selectedPostId}
							{sourceName}
							{sourceKind}
							showSource={sourceLink === 'favorite' || sourceLink === 'later'}
							{podcastArtwork}
							{busy}
							onToggle={() => onToggle(item.postId)}
							onCollection={(collection) =>
								onCollection(item.postId, collection)}
						/>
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
</div>
