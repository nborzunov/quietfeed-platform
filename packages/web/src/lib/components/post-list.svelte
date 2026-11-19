<script lang="ts">
	import type { Snippet } from 'svelte'
	import PostActions from '#lib/components/post-actions.svelte'
	import { ScrollArea } from 'bits-ui'
	import { ArrowLeftIcon, ClockIcon, HeartIcon } from 'phosphor-svelte'
	import type { FeedItem, SourceKind } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import PostThumbnail from '#lib/components/post-thumbnail.svelte'
	import UnsubscribeMenu from '#lib/components/unsubscribe-menu.svelte'
	import { readerHref, type KindFilter } from '#lib/reader/href.ts'
	import {
		formatWhen,
		kindLabel,
		plainSnippet,
		postCountLabel,
	} from '#lib/reader/text.ts'

	let {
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
		toolbar,
		status,
		totalCount,
	}: {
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
	} = $props()
</script>

<div class="flex h-full min-h-0 flex-col">
	<header class="shrink-0 border-b border-line/70 px-4 pt-5 pb-3 md:px-5">
		<div class="flex items-start justify-between gap-3">
			{#if showBack}
				<a
					href={readerHref({ kind })}
					class="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-hover hover:text-ink md:hidden"
					aria-label="Back to subscriptions"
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
							? `${items.length} of ${postCountLabel(totalCount)}`
							: postCountLabel(items.length)}
					</p>
				{/if}
			</div>
			{#if sourceLink !== 'favorite' && sourceLink !== 'later'}<UnsubscribeMenu
					disabled={busy}
					label="Unsubscribe from {sourceName}"
					{onUnsubscribe}
				/>{/if}
		</div>
		{@render status()}
		{@render toolbar()}
	</header>

	{#if error}
		<p class="px-4 py-6 text-base text-accent md:px-6" role="status">{error}</p>
	{:else if items.length === 0}
		<p class="px-4 py-14 text-base leading-relaxed text-muted md:px-6">
			{totalCount > 0
				? 'No posts match this view. Try clearing your search or filters.'
				: sourceLink === 'favorite'
					? 'No favorites here yet. Add a post to Favorites from its options menu.'
					: sourceLink === 'later'
						? 'Nothing saved for Later. Save a post from its options menu.'
						: 'This subscription has no posts yet.'}
		</p>
	{:else}
		<ScrollArea.Root class="min-h-0 flex-1">
			<ScrollArea.Viewport class="h-full w-full">
				<ul class="px-3 py-2">
					{#each items as item, index (item.postId)}
						{@const snippet = plainSnippet(item.contentSnippet)}
						<li
							class={[
								'motion-rise relative grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-2xl transition-[background-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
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
								aria-label="Open post: {item.title?.trim() || 'Untitled post'}"
							></a>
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
										{item.title?.trim() || 'Untitled post'}
									</span>
									<span
										class="mt-1.5 flex items-center gap-2 text-xs font-semibold tracking-wide text-muted"
									>
										{#if sourceLink === 'favorite' || sourceLink === 'later'}<span
												class="max-w-40 truncate"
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
											<time datetime={item.pubDate}>
												{formatWhen(item.pubDate)}
											</time>
										{/if}
										<span
											class={item.read ? 'text-muted' : 'font-bold text-accent'}
										>
											{item.read ? 'Read' : 'Unread'}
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
									title={item.title?.trim() || 'Untitled post'}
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
