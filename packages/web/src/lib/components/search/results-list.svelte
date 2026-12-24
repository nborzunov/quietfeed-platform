<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowClockwiseIcon } from 'phosphor-svelte'
	import { ScrollArea } from 'bits-ui'
	import type { Attachment } from 'svelte/attachments'
	import type { PostSummary } from '#lib/api.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import LoadError from '#lib/components/load-error.svelte'
	import LoadMoreRow from '#lib/components/load-more-row.svelte'
	import ResultRow from './result-row.svelte'
	import ResultSkeleton from './result-skeleton.svelte'
	import { quietButtonClass } from '#lib/reader/styles.ts'
	import type { SearchResultsState } from '#lib/search/results.ts'

	/** What the search page's list shows, from the first words to the last page. */
	let {
		words,
		state,
		posts,
		searchText,
		filtered,
		openPostId,
		focusPost,
		hrefOf,
		onRetry,
		onLoadMore,
		onClearFilters,
	}: {
		/** The words being searched for; empty before a search. */
		words: string
		state: SearchResultsState
		/** The results' Posts with their latest read, Favorite and Later, in the same order. */
		posts: PostSummary[]
		/** Search looks inside Posts, not only at titles. */
		searchText: boolean
		/** A Kind or Source narrows the search. */
		filtered: boolean
		openPostId: string
		/** The Post opened last, new each time one opens or closes: its row is brought back into view. */
		focusPost: { postId: string } | null
		hrefOf: (postId: string) => string
		onRetry: () => void
		onLoadMore: (options?: { retry?: boolean }) => void
		onClearFilters: () => void
	} = $props()

	/** Brings the open or last opened result into view, and focuses it unless the focus is elsewhere (the field, the Post). */
	function reveal(target: { postId: string } | null): Attachment<HTMLElement> {
		return (node) => {
			if (!target) return
			const row = node.querySelector<HTMLElement>(
				`[data-post-id="${CSS.escape(target.postId)}"]`,
			)
			if (!row || row.offsetParent === null) return
			row.scrollIntoView({ block: 'nearest' })
			const focused = document.activeElement
			if (focused && focused !== document.body && !node.contains(focused))
				return
			row.querySelector<HTMLElement>('a')?.focus({ preventScroll: true })
		}
	}
	/** Another search starts at its first result. */
	function startAtTop(_answered: unknown): Attachment<HTMLElement> {
		return (node) => {
			node.closest('[data-scroll-viewport]')?.scrollTo({ top: 0 })
		}
	}
	let answered = $derived(state.answered)
</script>

{#snippet titlesOnly()}
	{m.search.titlesOnly}
	<a
		class="font-semibold text-ink underline underline-offset-4"
		href="/settings"
	>
		{m.settings}
	</a>.
{/snippet}

{#if !words}
	<p class="px-6 py-10 text-center text-base text-muted">
		{searchText ? m.search.intro : m.search.introTitles}
	</p>
{:else if state.error?.down}
	<EmptyState
		class="min-h-0 flex-1 overflow-y-auto"
		illustration="search"
		title={m.search.downTitle}
		description={m.search.downDescription}
	>
		<button type="button" class={quietButtonClass} onclick={onRetry}>
			<ArrowClockwiseIcon size={18} aria-hidden="true" />
			<span>{m.retry}</span>
		</button>
	</EmptyState>
{:else if state.error}
	<LoadError
		class="px-4 py-6 md:px-6"
		message={state.error.message}
		{onRetry}
	/>
{:else if !answered}
	<ResultSkeleton rows={5} />
{:else if posts.length === 0}
	<EmptyState
		class="min-h-0 flex-1 overflow-y-auto"
		illustration="search"
		title={searchText
			? m.search.nothing(answered.q.trim())
			: m.search.nothingInTitles(answered.q.trim())}
		description={filtered
			? m.search.filtersHide
			: searchText
				? m.search.nothingTip
				: titlesOnly}
	>
		{#if filtered}
			<button type="button" class={quietButtonClass} onclick={onClearFilters}>
				{m.clearFilters}
			</button>
		{/if}
	</EmptyState>
{:else}
	{#if state.approximate}
		<p class="shrink-0 px-6 pt-3 text-sm text-muted" role="status">
			{m.search.approximate(answered.q.trim())}
		</p>
	{/if}
	<ScrollArea.Root class="min-h-0 flex-1">
		<ScrollArea.Viewport class="h-full w-full" data-scroll-viewport>
			<ul
				class="grid gap-0.5 px-3 py-2"
				aria-label={m.search.results}
				aria-busy={state.loading}
				{@attach startAtTop(answered)}
				{@attach reveal(focusPost)}
			>
				{#each posts as post, index (post.postId)}
					<li
						class={[
							'motion-rise relative rounded-2xl transition-colors duration-(--duration-control) ease-control',
							post.postId === openPostId
								? 'bg-accent-soft/65'
								: 'hover:bg-hover',
						]}
						style:--i={index}
						data-post-id={post.postId}
					>
						<!-- The first Post adds a history entry; opening another replaces it, so Back returns to the results. -->
						<a
							class="block rounded-2xl py-3.5 pr-4 pl-6"
							href={hrefOf(post.postId)}
							aria-current={post.postId === openPostId ? 'page' : undefined}
							data-sveltekit-replacestate={openPostId ? 'true' : 'false'}
							data-sveltekit-reset="false"
						>
							<ResultRow result={state.results[index]!} {post} />
						</a>
					</li>
				{/each}
				{#if state.hasMore || state.loadingMore || state.moreError}
					<LoadMoreRow
						shown={posts.length}
						loading={state.loading}
						loadingMore={state.loadingMore}
						moreError={state.moreError}
						{onLoadMore}
					/>
				{/if}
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
