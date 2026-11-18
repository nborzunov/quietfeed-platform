<script lang="ts">
	import { ScrollArea } from 'bits-ui'
	import { ArrowLeftIcon, CheckCircleIcon, CircleIcon } from 'phosphor-svelte'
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
	}: {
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
	<header
		class="flex shrink-0 items-start justify-between gap-3 border-b border-line/70 px-4 py-5 md:px-5"
	>
		<div class="min-w-0">
			{#if showBack}
				<a
					href={readerHref({ kind })}
					class="mb-4 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-base font-semibold text-muted transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-hover hover:text-ink md:hidden"
				>
					<ArrowLeftIcon size={16} weight="regular" aria-hidden="true" />
					Subscriptions
				</a>
			{/if}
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
				<p class="mt-2 text-sm text-muted">{postCountLabel(items.length)}</p>
			{/if}
		</div>
		{#if sourceLink !== 'favorite' && sourceLink !== 'later'}<UnsubscribeMenu
				disabled={busy}
				label="Unsubscribe from {sourceName}"
				{onUnsubscribe}
			/>{/if}
	</header>

	{#if error}
		<p class="px-4 py-6 text-base text-accent md:px-6" role="status">{error}</p>
	{:else if items.length === 0}
		<p class="px-4 py-14 text-base leading-relaxed text-muted md:px-6">
			This subscription has no posts yet.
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
									kind={sourceKind}
									sizeClass="size-14"
								/>
								<span class="min-w-0">
									<span
										class={[
											'block truncate text-[1.0625rem] leading-snug',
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
							<div class="relative z-10 flex">
								<button
									class="p-3"
									aria-label="Favorite"
									aria-pressed={!!item.favoriteAt}
									disabled={busy}
									onclick={() => onCollection(item.postId, 'favorite')}
								>
									{item.favoriteAt ? '♥' : '♡'}
								</button>
								<button
									class="p-3"
									aria-label="Save for later"
									aria-pressed={!!item.laterAt}
									disabled={busy}
									onclick={() => onCollection(item.postId, 'later')}
								>
									◷
								</button>
								<button
									type="button"
									class={[
										'relative z-10 mr-1 grid size-11 place-items-center rounded-xl text-muted transition-[background-color,color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-reader hover:text-accent active:scale-[0.97] disabled:opacity-45',
										!item.read && 'text-accent',
									]}
									aria-label="Mark {item.read
										? 'unread'
										: 'read'}: {item.title?.trim() || 'Untitled post'}"
									disabled={busy}
									onclick={() => onToggle(item.postId)}
								>
									{#if item.read}
										<CheckCircleIcon
											size={22}
											weight="regular"
											aria-hidden="true"
										/>
									{:else}
										<CircleIcon size={22} weight="regular" aria-hidden="true" />
									{/if}
								</button>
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
