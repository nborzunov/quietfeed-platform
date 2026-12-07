<script lang="ts">
	import type { Snippet } from 'svelte'
	import { Tooltip } from 'bits-ui'
	import TooltipContent from '#lib/components/tooltip-content.svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import { ariaKeyShortcuts } from '#lib/shortcuts/keys.ts'
	import {
		shortcutBindings,
		type ShortcutActionId,
	} from '#lib/shortcuts/bindings.ts'
	/**
	 * The one tooltip for any control: wraps a Bits UI Tooltip around the
	 * trigger the caller renders (`trigger` receives the props to spread onto it).
	 * Hover (mouse only, so touch taps are never blocked) and keyboard focus open it.
	 * The trigger keeps its own accessible name. The tooltip is hidden from the
	 * accessibility tree unless `describe` is set, for text that adds to the
	 * name (reasons, exact times) rather than repeating it.
	 * `shortcut` names the catalog action the trigger performs: the tooltip
	 * ends with its current key and the trigger announces it
	 * (`aria-keyshortcuts`).
	 * Timing is app-wide (`tooltip-timing.ts`): no tooltip sets its own delay.
	 */
	let {
		content,
		side = 'top',
		describe = false,
		focusable = false,
		class: className = '',
		shortcut,
		trigger,
	}: {
		content: string
		side?: 'top' | 'right' | 'bottom' | 'left'
		describe?: boolean
		/** Make a non-interactive trigger (plain text) reachable by keyboard. */
		focusable?: boolean
		class?: string
		shortcut?: ShortcutActionId
		trigger: Snippet<[{ props: Record<string, unknown> }]>
	} = $props()
	let keys = $derived(
		shortcut ? ariaKeyShortcuts($shortcutBindings[shortcut]) : undefined,
	)
</script>

<Tooltip.Root>
	<Tooltip.Trigger>
		{#snippet child({ props })}
			{@render trigger({
				props: {
					...props,
					...(describe ? {} : { 'aria-describedby': undefined }),
					...(focusable ? { tabindex: 0 } : {}),
					...(keys ? { 'aria-keyshortcuts': keys } : {}),
				},
			})}
		{/snippet}
	</Tooltip.Trigger>
	<TooltipContent {side} class={className} ariaHidden={!describe}>
		{#if shortcut}<span class="inline-flex items-center">
				{content}<KeyHint action={shortcut} class="ml-3" />
			</span>{:else}{content}{/if}
	</TooltipContent>
</Tooltip.Root>
