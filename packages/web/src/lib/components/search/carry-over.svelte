<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { MagnifyingGlassIcon } from 'phosphor-svelte'
	import type { CarryOver } from '#lib/search/copy.ts'
	import { quietButtonClass } from '#lib/reader/styles.ts'

	/** From a title filter to global search with the same words: the list's last row, or an empty state's button. */
	let {
		to,
		variant,
	}: {
		to: CarryOver
		variant: 'row' | 'button'
	} = $props()
</script>

<a
	href={to.href}
	class={variant === 'button'
		? [quietButtonClass, 'max-w-full']
		: 'flex min-h-13 items-center gap-3 rounded-2xl px-3 py-2 text-base font-bold text-accent transition-colors duration-(--duration-control) ease-control hover:bg-hover'}
	data-carry-over
>
	<MagnifyingGlassIcon
		size={18}
		weight="bold"
		class="shrink-0"
		aria-hidden="true"
	/>
	<span class="min-w-0 truncate">{m.search.carryOver(to.words)}</span>
</a>
