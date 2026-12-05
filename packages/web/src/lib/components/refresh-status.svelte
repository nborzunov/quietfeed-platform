<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowClockwiseIcon } from 'phosphor-svelte'
	import Tip from '#lib/components/tip.svelte'
	import type { TimelineFeed } from '#lib/api.ts'
	import { formatUpdated, formatDateTime } from '#lib/reader/text.ts'
	import { refreshAvailableAt } from '#lib/reader/shortcuts.ts'
	import { iconButtonClass } from '#lib/reader/styles.ts'

	/**
	 * Refresh as an icon action in the Post list header. When the list was last
	 * read, and when Refresh is next available, live in its tooltip
	 * (DESIGN.md → Tooltips) instead of a status line of their own.
	 */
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
	let availableAt = $derived(refreshAvailableAt(feed))
	let coolingDown = $derived(availableAt > now)
	/** aria-disabled, not disabled: it stays focusable and hoverable, so its reason shows. */
	let unavailable = $derived(busy || refreshing || coolingDown)
	let updated = $derived(
		m.updatedWhen(
			formatUpdated(feed.lastFetchAt, now),
			formatDateTime(feed.lastFetchAt),
		),
	)
</script>

<Tip
	content={refreshing
		? m.live.refreshing
		: coolingDown
			? m.withUpdated(
					m.availableAt(formatDateTime(new Date(availableAt).toISOString())),
					updated,
				)
			: m.withUpdated(m.checkForNewPosts, updated)}
	side="bottom"
	describe
	shortcut="subscription.refresh"
>
	{#snippet trigger({ props })}<button
			{...props}
			type="button"
			class={[
				iconButtonClass,
				unavailable && 'opacity-50 hover:bg-transparent',
			]}
			aria-label={refreshing
				? m.live.refreshing
				: coolingDown
					? m.refreshIn(Math.ceil((availableAt - now) / 60000))
					: m.refresh}
			aria-disabled={unavailable}
			data-refreshing={refreshing || undefined}
			onclick={() => {
				if (!unavailable) onRefresh()
			}}
		>
			<span class={['inline-flex', refreshing && 'motion-breathe']}>
				<ArrowClockwiseIcon size={19} aria-hidden="true" />
			</span>
		</button>{/snippet}
</Tip>
{#if refreshing}<span class="sr-only" role="status">
		{m.live.refreshing}
	</span>{/if}
