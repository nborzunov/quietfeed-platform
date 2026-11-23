<script lang="ts">
	import { Tooltip } from 'bits-ui'
	import TooltipContent from '#lib/components/tooltip-content.svelte'
	import { formatCount, isCapped } from '#lib/reader/count.ts'
	/** Compact count marker; hidden at 0. Shows `99+` above 99 with the exact number in a tooltip. */
	let {
		count,
		label,
		tooltip = true,
		class: className = '',
	}: {
		count: number
		/** Accessible text for the exact count, e.g. "120 unread". */
		label: string
		/** Set false when a parent tooltip already shows the exact count. */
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
		<Tooltip.Root>
			<Tooltip.Trigger>
				{#snippet child({ props })}<span
						{...props}
						class="{badgeClass} {className}"
						data-count-badge
					>
						{@render content()}
					</span>{/snippet}
			</Tooltip.Trigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip.Root>
	{:else}
		<span class="{badgeClass} {className}" data-count-badge>
			{@render content()}
		</span>
	{/if}
{/if}
