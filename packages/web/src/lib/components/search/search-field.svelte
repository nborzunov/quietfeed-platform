<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { MagnifyingGlassIcon, XIcon } from 'phosphor-svelte'
	import { fieldClass, iconButtonClass } from '#lib/reader/styles.ts'

	/** The search page's large field. */
	let {
		value,
		onType,
		onSubmit,
	}: {
		value: string
		onType: (text: string) => void
		onSubmit: () => void
	} = $props()
	let input = $state<HTMLInputElement | null>(null)
</script>

<form
	class="search-glide relative"
	role="search"
	onsubmit={(event) => {
		event.preventDefault()
		onSubmit()
	}}
>
	<MagnifyingGlassIcon
		class="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-accent"
		size={22}
		weight="bold"
		aria-hidden="true"
	/>
	<input
		bind:this={input}
		type="text"
		enterkeyhint="search"
		autocomplete="off"
		class="{fieldClass} pr-14 pl-12 text-lg"
		aria-label={m.search.title}
		placeholder={m.search.title}
		{value}
		data-global-search
		oninput={(event) => onType(event.currentTarget.value)}
	/>
	{#if value}
		<button
			type="button"
			class="{iconButtonClass} absolute top-1/2 right-2 -translate-y-1/2"
			aria-label={m.search.clear}
			onclick={() => {
				onType('')
				input?.focus()
			}}
		>
			<XIcon size={18} aria-hidden="true" />
		</button>
	{/if}
</form>
