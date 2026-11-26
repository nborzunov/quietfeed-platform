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
		ariaHidden = false,
	}: {
		children: Snippet
		side?: 'top' | 'right' | 'bottom' | 'left'
		sideOffset?: number
		class?: string
		/** Hide from assistive technology when the trigger's own name already says it. */
		ariaHidden?: boolean
	} = $props()
</script>

<Tooltip.Portal>
	<Tooltip.Content
		{side}
		{sideOffset}
		collisionPadding={8}
		class="{tooltipClass} {className}"
		aria-hidden={ariaHidden || undefined}
	>
		{@render children()}
	</Tooltip.Content>
</Tooltip.Portal>
