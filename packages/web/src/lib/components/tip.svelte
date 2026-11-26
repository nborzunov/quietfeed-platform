<script lang="ts">
	import type { Snippet } from 'svelte'
	import { Tooltip } from 'bits-ui'
	import TooltipContent from '#lib/components/tooltip-content.svelte'
	/**
	 * The one tooltip for any control: wraps a Bits UI Tooltip around the
	 * trigger the caller renders (`trigger` receives the props to spread onto it).
	 * Hover (mouse only, so touch taps are never blocked) and keyboard focus open it.
	 * The trigger keeps its own accessible name. The tooltip is hidden from the
	 * accessibility tree unless `describe` is set, for text that adds to the
	 * name (reasons, exact times) rather than repeating it.
	 */
	let {
		content,
		side = 'top',
		delay = 280,
		describe = false,
		focusable = false,
		class: className = '',
		trigger,
	}: {
		content: string
		side?: 'top' | 'right' | 'bottom' | 'left'
		delay?: number
		describe?: boolean
		/** Make a non-interactive trigger (plain text) reachable by keyboard. */
		focusable?: boolean
		class?: string
		trigger: Snippet<[{ props: Record<string, unknown> }]>
	} = $props()
</script>

<Tooltip.Root delayDuration={delay}>
	<Tooltip.Trigger>
		{#snippet child({ props })}
			{@render trigger({
				props: {
					...props,
					...(describe ? {} : { 'aria-describedby': undefined }),
					...(focusable ? { tabindex: 0 } : {}),
				},
			})}
		{/snippet}
	</Tooltip.Trigger>
	<TooltipContent {side} class={className} ariaHidden={!describe}>
		{content}
	</TooltipContent>
</Tooltip.Root>
