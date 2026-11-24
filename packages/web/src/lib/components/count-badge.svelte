<script lang="ts">
	import Tip from '#lib/components/tip.svelte'
	import { formatCount, isCapped } from '#lib/reader/count.ts'
	/** Compact count marker; hidden at 0. Shows `99+` above 99 with the exact number in a tooltip. */
	let {
		count,
		label,
		tooltip = true,
		class: className = '',
	}: {
		count: number
		/** The exact count as text, e.g. "120 unread": the capped badge's tooltip and accessible name. */
		label: string
		/**
		 * Set false inside a control whose accessible name and tooltip already
		 * carry the exact count: the badge is then purely visual, so the count is
		 * not announced twice.
		 */
		tooltip?: boolean
		class?: string
	} = $props()
	const badgeClass =
		'inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-bold leading-5 text-canvas tabular-nums'
</script>

{#snippet content()}
	<span aria-hidden="true">{formatCount(count)}</span><span class="sr-only">
		{label}
	</span>
{/snippet}

{#if count > 0}
	{#if tooltip && isCapped(count)}
		<Tip content={label}>
			{#snippet trigger({ props })}<span
					{...props}
					class="{badgeClass} {className}"
					data-count-badge
				>
					{@render content()}
				</span>{/snippet}
		</Tip>
	{:else if tooltip}
		<span class="{badgeClass} {className}" data-count-badge>
			{@render content()}
		</span>
	{:else}
		<span class="{badgeClass} {className}" aria-hidden="true" data-count-badge>
			{formatCount(count)}
		</span>
	{/if}
{/if}
