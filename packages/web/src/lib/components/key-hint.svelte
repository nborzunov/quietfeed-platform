<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { bindingKeycaps, bindingText } from '#lib/shortcuts/keys.ts'
	import {
		shortcutBindings,
		type ShortcutActionId,
	} from '#lib/shortcuts/bindings.ts'

	/**
	 * The keys of a shortcut as keycaps ("Shift + A", "g then n", "1 to 4").
	 * Shown only on devices with a fine pointer that hovers; touch devices never
	 * see key hints. `inverted` sits on the ink tooltip bubble, `surface` in
	 * menus, the shortcut list and Settings. Pass `action` for an action's
	 * current key, or `binding` or `range` for a given one. Hints are visual:
	 * the control says its key with `aria-keyshortcuts` or its own name, so
	 * only `announce` (the shortcut list, where the key is the content) reads
	 * the keys out.
	 */
	let {
		action,
		binding,
		range,
		variant = 'inverted',
		announce = false,
		class: className = '',
	}: {
		action?: ShortcutActionId
		binding?: string | null
		range?: readonly [string, string]
		variant?: 'inverted' | 'surface'
		announce?: boolean
		class?: string
	} = $props()

	let keys = $derived(
		binding !== undefined ? binding : action ? $shortcutBindings[action] : null,
	)
	let steps = $derived(
		range ? [[range[0]], [range[1]]] : keys ? bindingKeycaps(keys) : [],
	)
	let text = $derived(
		range ? m.shortcuts.range(range[0], range[1]) : bindingText(keys),
	)
	let keycapClass = $derived(
		variant === 'inverted'
			? 'border-canvas/30 bg-canvas/14 text-canvas'
			: 'border-line bg-sunken/70 text-ink',
	)
	let joinerClass = $derived(
		variant === 'inverted' ? 'text-canvas/70' : 'text-muted',
	)
</script>

{#if steps.length > 0}
	<span
		class="hidden shrink-0 items-center gap-1 text-xs font-bold pointer-fine:inline-flex {className}"
		data-key-hint
		aria-hidden={announce ? undefined : 'true'}
	>
		{#if announce}<span class="sr-only">{text}</span>{/if}
		{#each steps as step, stepIndex (stepIndex)}
			{#if stepIndex > 0}<span
					class="px-0.5 font-semibold {joinerClass}"
					aria-hidden="true"
				>
					{range ? m.shortcuts.to : m.shortcuts.then}
				</span>{/if}
			{#each step as key, keyIndex (keyIndex)}
				{#if keyIndex > 0}<span class={joinerClass} aria-hidden="true">
						+
					</span>{/if}<kbd
					class="inline-grid h-5.5 min-w-5.5 place-items-center rounded-lg border px-1.5 font-sans tabular-nums {keycapClass}"
					aria-hidden="true"
				>
					{key}
				</kbd>
			{/each}
		{/each}
	</span>
{/if}
