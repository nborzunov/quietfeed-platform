<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { CaretRightIcon, GearIcon } from 'phosphor-svelte'
	import EmptyState from '#lib/components/empty-state.svelte'
	import type { DigestHistoryViewState } from '#lib/digests/state.ts'
	import { digestDate, digestTitle } from '#lib/digests/format.ts'
	import { postCountLabel } from '#lib/reader/text.ts'
	import { quietButtonClass } from '#lib/reader/styles.ts'

	let {
		view,
		onLoadMore,
		onRetry,
	}: {
		view: DigestHistoryViewState
		onLoadMore: () => void
		onRetry: () => void
	} = $props()
</script>

{#if view.status === 'loading'}
	<p class="sr-only" role="status">{m.digests.loadingHistory}</p>
	<div
		class="mt-6 divide-y divide-line/70 rounded-2xl border border-line/70 bg-reader"
		aria-hidden="true"
	>
		{#each [0, 1, 2, 3] as index (index)}
			<div class="motion-rise grid gap-2 px-5 py-4" style:--i={index}>
				<div class="h-4 w-2/5 rounded-full bg-hover"></div>
				<div class="h-3 w-1/4 rounded-full bg-sunken"></div>
			</div>
		{/each}
	</div>
{:else if view.status === 'error'}
	<div class="mt-6">
		<p class="text-base text-accent" role="status">{view.message}</p>
		<button type="button" class="{quietButtonClass} mt-3" onclick={onRetry}>
			{m.retry}
		</button>
	</div>
{:else if view.digests.length === 0}
	<div class="mt-6">
		<EmptyState
			illustration="posts"
			title={m.digests.emptyTitle}
			description={m.digests.emptyDescription}
		>
			<a href="/settings?tab=notifications" class={quietButtonClass}>
				<GearIcon size={18} aria-hidden="true" />
				<span>{m.digests.digestSettings}</span>
			</a>
		</EmptyState>
	</div>
{:else}
	<ul
		class="mt-6 divide-y divide-line/70 overflow-hidden rounded-2xl border border-line/70 bg-reader"
	>
		{#each view.digests as digest, index (digest.digestId)}
			{@const title = digestTitle(digest)}
			{@const date = digestDate(digest)}
			{@const posts = postCountLabel(digest.postCount)}
			<li class="motion-rise" style:--i={Math.min(index, 8)}>
				<a
					href="/digests/{encodeURIComponent(digest.digestId)}"
					class="flex min-h-18 items-center gap-3 px-5 py-3 transition-colors duration-(--duration-control) ease-control hover:bg-hover"
					aria-label={m.digests.openDigest(title, date, posts)}
				>
					<span class="min-w-0 flex-1">
						<span class="block truncate text-base font-bold text-ink">
							{date}
						</span>
						<span class="mt-0.5 block text-sm text-muted">
							{title} · {posts}
						</span>
					</span>
					<CaretRightIcon
						size={18}
						class="shrink-0 text-muted"
						aria-hidden="true"
					/>
				</a>
			</li>
		{/each}
	</ul>
	{#if view.message}
		<p class="mt-3 text-sm font-semibold text-accent" role="status">
			{view.message}
		</p>
	{/if}
	{#if view.nextCursor}
		<div class="mt-4 flex justify-center">
			<button
				type="button"
				class={quietButtonClass}
				disabled={view.loadingMore}
				onclick={onLoadMore}
			>
				{view.loadingMore ? m.digests.loadingOlder : m.digests.showOlder}
			</button>
		</div>
	{/if}
{/if}
