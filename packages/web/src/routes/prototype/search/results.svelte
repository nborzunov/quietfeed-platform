<script lang="ts">
	// PROTOTYPE (#30), throwaway. Results or the state that replaces them.
	import EmptyState from '#lib/components/empty-state.svelte'
	import { quietButtonClass } from '#lib/reader/styles.ts'
	import ResultRow from './result-row.svelte'
	import type { SearchOutcome } from './data.ts'
	let {
		q,
		outcome,
		loading,
		down,
		filtered = false,
		compact = false,
		limit = Infinity,
		selectedId,
		activeIndex = -1,
		onOpen,
		onClearFilters,
		onRetry,
	}: {
		q: string
		outcome: SearchOutcome
		loading: boolean
		down: boolean
		filtered?: boolean
		compact?: boolean
		limit?: number
		selectedId?: string | null
		activeIndex?: number
		onOpen: (postId: string) => void
		onClearFilters?: () => void
		onRetry: () => void
	} = $props()
	let shown = $derived(outcome.results.slice(0, limit))
</script>

{#if !q.trim()}
	{#if !compact}
		<p class="px-6 py-10 text-center text-sm text-muted">
			Searches the titles and text of everything you follow.
		</p>
	{/if}
{:else if down}
	<div class={compact ? 'px-5 py-6' : 'px-6 py-10'} role="alert">
		<p class="text-base font-bold text-ink">Search isn’t available right now</p>
		<p class="mt-1 text-sm text-muted">
			You can still filter any list by title.
		</p>
		<button type="button" class="{quietButtonClass} mt-4" onclick={onRetry}>
			Try again
		</button>
	</div>
{:else if loading}
	<div class="motion-breathe grid gap-1 p-2" role="status">
		<span class="sr-only">Searching</span>
		{#each { length: compact ? 3 : 5 } as _, i (i)}
			<div class="grid gap-2.5 px-4 py-4">
				<div class="h-4 w-3/5 rounded-full bg-hover"></div>
				<div class="h-3 w-11/12 rounded-full bg-sunken"></div>
				<div class="h-3 w-1/3 rounded-full bg-sunken"></div>
			</div>
		{/each}
	</div>
{:else if shown.length === 0}
	{#if compact}
		<div class="px-5 py-6">
			<p class="text-base font-bold text-ink">No Posts match “{q.trim()}”</p>
			<p class="mt-1 text-sm text-muted">Try fewer or different words.</p>
		</div>
	{:else}
		<EmptyState
			illustration="search"
			title="No Posts match “{q.trim()}”"
			description={filtered
				? 'Your filters may be hiding some.'
				: 'Try fewer or different words.'}
		>
			{#if filtered && onClearFilters}<button
					type="button"
					class={quietButtonClass}
					onclick={onClearFilters}
				>
					Clear filters
				</button>{/if}
		</EmptyState>
	{/if}
{:else}
	{#if outcome.approximate}
		<p class="px-6 pt-3 pb-1 text-sm text-muted" role="status">
			No exact matches for “{q.trim()}”. Showing similar words.
		</p>
	{/if}
	<ul class="grid gap-0.5 p-2">
		{#each shown as result, i (result.post.postId)}
			<li>
				<ResultRow
					{result}
					{compact}
					id="result-{i}"
					selected={i === activeIndex || result.post.postId === selectedId}
					onOpen={() => onOpen(result.post.postId)}
				/>
			</li>
		{/each}
	</ul>
{/if}
