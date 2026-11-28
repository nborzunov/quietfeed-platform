<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowClockwiseIcon } from 'phosphor-svelte'
	import Tip from '#lib/components/tip.svelte'
	import type { TimelineFeed } from '#lib/api.ts'
	import { refreshFailureMessage } from '#lib/api-failure.ts'
	import { formatUpdated, formatDateTime } from '#lib/reader/text.ts'

	let {
		feed,
		now,
		busy,
		refreshing = false,
		onRefresh,
	}: {
		feed: TimelineFeed
		now: number
		busy: boolean
		/** A refresh of this Source is running, started by anyone (live). */
		refreshing?: boolean
		onRefresh: () => void
	} = $props()
	let availableAt = $derived(
		Math.max(
			feed.refresh?.manualAt ? feed.refresh.manualAt + 300000 : 0,
			feed.refresh?.retryAt ?? 0,
		),
	)
	let coolingDown = $derived(availableAt > now)
	/** aria-disabled, not disabled: it stays focusable and hoverable, so its reason shows. */
	let unavailable = $derived(busy || refreshing || coolingDown)
</script>

<div
	class="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-faint"
>
	{#if refreshing}
		<span
			class="motion-breathe inline-flex items-center gap-1.5 font-semibold text-muted"
			role="status"
			data-refreshing
		>
			<ArrowClockwiseIcon size={14} aria-hidden="true" />{m.live.refreshing}
		</span>
	{:else}
		<Tip content={formatDateTime(feed.lastFetchAt)} describe focusable>
			{#snippet trigger({ props })}<time {...props}>
					{m.updated}
					{formatUpdated(feed.lastFetchAt, now)}
				</time>{/snippet}
		</Tip>
	{/if}
	<Tip
		content={coolingDown
			? m.availableAt(formatDateTime(new Date(availableAt).toISOString()))
			: m.checkForNewPosts}
		describe
		shortcut="subscription.refresh"
	>
		{#snippet trigger({ props })}<button
				{...props}
				class={[
					'inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 font-semibold text-muted transition-colors',
					unavailable
						? 'opacity-50'
						: 'hover:bg-hover hover:text-ink active:scale-[0.98]',
				]}
				aria-disabled={unavailable}
				onclick={() => {
					if (!unavailable) onRefresh()
				}}
			>
				<ArrowClockwiseIcon size={14} aria-hidden="true" />
				{coolingDown
					? m.refreshIn(Math.ceil((availableAt - now) / 60000))
					: m.refresh}
			</button>{/snippet}
	</Tip>
</div>
{#if feed.refresh?.error}<p
		class="mt-2 rounded-lg bg-accent-soft/60 px-3 py-2 text-sm text-accent"
		role="status"
	>
		{refreshFailureMessage(feed.refresh.error)}
	</p>{/if}
