<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import type { Snippet } from 'svelte'
	import { quietButtonClass } from '#lib/reader/styles.ts'
	import PostActions from '#lib/components/post-actions.svelte'
	import { ScrollArea } from 'bits-ui'
	import { ArrowLeftIcon, ClockIcon, HeartIcon } from 'phosphor-svelte'
	import type { FeedItem, SourceKind } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import PostThumbnail from '#lib/components/post-thumbnail.svelte'
	import SourceBell from '#lib/components/notifications/source-bell.svelte'
	import UnsubscribeMenu from '#lib/components/unsubscribe-menu.svelte'
	import { readerHref, type KindFilter } from '#lib/reader/href.ts'
	import {
		formatWhen,
		kindLabel,
		plainSnippet,
		postCountLabel,
	} from '#lib/reader/text.ts'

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
	const descriptionId = $props.id()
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
						{@const snippet = plainSnippet(item.contentSnippet)}
						<li
							class={[
								'motion-rise relative grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-2xl transition-[background-color,box-shadow] duration-(--duration-control) ease-control',
								item.postId === selectedPostId
									? 'bg-accent-soft/65'
									: 'hover:bg-hover',
							]}
							style:--i={index}
						>
							<a
								class="absolute inset-0 z-0 rounded-2xl"
								href={readerHref({
									kind,
									source: sourceLink,
									post: item.postId,
								})}
								aria-current={item.postId === selectedPostId
									? 'page'
									: undefined}
								aria-label={m.openPost(item.title?.trim() || m.untitledPost)}
								aria-describedby={`${descriptionId}-${index}`}
							></a>
							<span class="sr-only" id={`${descriptionId}-${index}`}>
								{item.sourceTitle || sourceName}. {item.pubDate
									? formatWhen(item.pubDate) + '.'
									: ''}
								{item.read ? m.read : m.unread}. {item.favoriteAt
									? m.inFavorites
									: ''}
								{item.laterAt ? m.savedForLaterDescription : ''}
							</span>
							<div
								class="pointer-events-none relative z-0 grid min-h-[5.5rem] min-w-0 grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-2 py-3.5 md:px-3"
								aria-hidden="true"
							>
								<PostThumbnail
									imageUrl={item.imageUrl ?? podcastArtwork ?? undefined}
									link={item.link}
									content={item.content}
									kind={item.kind ?? sourceKind}
									sizeClass="size-14"
								/>
								<span class="min-w-0">
									<span
										class={[
											'line-clamp-2 text-[1.0625rem] leading-snug',
											item.read
												? 'font-semibold text-muted'
												: 'font-bold text-ink',
										]}
									>
										{item.title?.trim() || m.untitledPost}
									</span>
									<span
										class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-wide text-muted"
									>
										{#if sourceLink === 'favorite' || sourceLink === 'later'}<span
												class="w-full truncate md:w-auto md:max-w-40"
											>
												{item.sourceTitle}
											</span>{/if}
										{#if item.favoriteAt}<HeartIcon
												size={13}
												weight="fill"
												class="text-accent"
											/>{/if}
										{#if item.laterAt}<ClockIcon
												size={13}
												weight="fill"
												class="text-accent"
											/>{/if}
										{#if item.pubDate}
											<time
												class="shrink-0 whitespace-nowrap"
												datetime={item.pubDate}
											>
												{formatWhen(item.pubDate)}
											</time>
										{/if}
										<span
											class={item.read ? 'text-muted' : 'font-bold text-accent'}
										>
											{item.read ? m.read : m.unread}
										</span>
									</span>
									{#if snippet}
										<span
											class="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted"
										>
											{snippet}
										</span>
									{/if}
								</span>
							</div>
							<div class="relative z-10 pr-1">
								<PostActions
									title={item.title?.trim() || m.untitledPost}
									read={item.read}
									favorite={!!item.favoriteAt}
									later={!!item.laterAt}
									{busy}
									onToggle={() => onToggle(item.postId)}
									onCollection={(collection) =>
										onCollection(item.postId, collection)}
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
</div>
