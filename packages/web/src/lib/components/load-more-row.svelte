<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import Spinner from '#lib/components/spinner.svelte'
	import { nearEnd } from '#lib/navigation/near-end.ts'
	import { quietButtonClass } from '#lib/reader/styles.ts'

	/** The last row of a list with more pages: coming near loads the next one, a failed one offers Try again. */
	let {
		shown,
		loading,
		loadingMore,
		moreError,
		onLoadMore,
	}: {
		/** How many rows the list shows; more of them ask again while this row is in view. */
		shown: number
		loading: boolean
		loadingMore: boolean
		moreError: string | null
		/** `retry` after a failed page (Try again); scrolling never retries. */
		onLoadMore: (options?: { retry?: boolean }) => void
	} = $props()
</script>

<li
	class="grid min-h-16 place-items-center py-3"
	{@attach nearEnd(() => onLoadMore(), shown, loading, loadingMore)}
>
	{#if moreError}
		<div class="grid justify-items-center gap-2">
			<p class="text-sm text-accent" role="status">
				{m.morePostsFailed}
			</p>
			<button
				type="button"
				class={quietButtonClass}
				onclick={() => onLoadMore({ retry: true })}
			>
				{m.retry}
			</button>
		</div>
	{:else}
		<span class="text-muted" role="status">
			<Spinner /><span class="sr-only">{m.loadingMorePosts}</span>
		</span>
	{/if}
</li>
