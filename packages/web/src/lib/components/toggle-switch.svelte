<script lang="ts">
	/**
	 * The shared labelled on/off switch (settings, reader filters); the label is
	 * the visible text or an accessible name. See "Switch" in DESIGN.md.
	 */
	let {
		checked,
		label,
		disabled = false,
		hideLabel = false,
		size = 'base',
		onChange,
	}: {
		checked: boolean
		label: string
		disabled?: boolean
		/** Keep the label as the accessible name only. */
		hideLabel?: boolean
		/** `sm` for dense popovers such as the reader filters. */
		size?: 'base' | 'sm'
		onChange: (checked: boolean) => void
	} = $props()
</script>

<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={hideLabel ? label : undefined}
	{disabled}
	onclick={() => onChange(!checked)}
	class={[
		// Focus uses the global ring (3px accent, 3px offset) on the control radius.
		'flex min-h-11 items-center justify-between gap-4 rounded-xl font-semibold text-ink disabled:opacity-55',
		size === 'sm' ? 'text-sm' : 'text-base',
	]}
>
	{#if !hideLabel}<span>{label}</span>{/if}
	<span
		class={[
			'flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors',
			checked ? 'bg-accent' : 'bg-line',
		]}
		aria-hidden="true"
	>
		<span
			class={[
				'size-5 rounded-full bg-reader shadow-sm transition-transform',
				checked && 'translate-x-4',
			]}
		></span>
	</span>
</button>
