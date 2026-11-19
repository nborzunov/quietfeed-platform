<script lang="ts">
	import type { Snippet } from 'svelte'
	import { Tooltip } from 'bits-ui'
	import { tooltipClass } from '#lib/reader/styles.ts'
	/** Content for an existing Tooltip.Root/Trigger; keeps portal, spacing and styling consistent. */
	let {
		children,
		side = 'top',
		sideOffset = 8,
		class: className = '',
	}: {
		children: Snippet
		side?: 'top' | 'right' | 'bottom' | 'left'
		sideOffset?: number
		class?: string
	} = $props()
</script>

<Tooltip.Portal>
	<Tooltip.Content {side} {sideOffset} class="{tooltipClass} {className}">
		{@render children()}
	</Tooltip.Content>
</Tooltip.Portal>
