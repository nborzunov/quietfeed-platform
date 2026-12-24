<script lang="ts">
	// PROTOTYPE (#30), throwaway. The two local boxes, restyled as filters.
	import { FunnelSimpleIcon, XIcon } from 'phosphor-svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	let {
		value = $bindable(''),
		label,
		look,
		hint = false,
	}: {
		value: string
		label: string
		/** `box`: today's field with a funnel. `line`: a bare underlined field. */
		look: 'box' | 'line'
		hint?: boolean
	} = $props()
</script>

<label class="relative block min-w-0">
	<span class="sr-only">{label}</span>
	<FunnelSimpleIcon
		class={[
			'pointer-events-none absolute top-1/2 -translate-y-1/2',
			look === 'box' ? 'left-3' : 'left-0.5',
			value ? 'text-accent' : 'text-faint',
		]}
		size={17}
		aria-hidden="true"
	/>
	<input
		type="text"
		bind:value
		placeholder={label}
		data-local-filter
		class={[
			'h-10 w-full text-sm text-ink shadow-none placeholder:text-faint',
			look === 'box'
				? 'rounded-xl border border-line/70 bg-sunken/35 pr-9 pl-9 focus:border-accent focus:ring-2 focus:ring-accent/15'
				: 'border-0 border-b border-line bg-transparent pr-9 pl-7 focus:border-accent focus:ring-0',
		]}
	/>
	{#if value}<button
			type="button"
			class="absolute top-1/2 right-1 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink"
			aria-label="Clear filter"
			onclick={() => (value = '')}
		>
			<XIcon size={14} aria-hidden="true" />
		</button>{:else if hint}<span
			class="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2"
		>
			<KeyHint binding="/" variant="surface" />
		</span>{/if}
</label>
