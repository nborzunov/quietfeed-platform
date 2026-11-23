<script lang="ts">
	/** A labelled on/off switch; the label is the visible text or an accessible name. */
	let {
		checked,
		label,
		disabled = false,
		hideLabel = false,
		onChange,
	}: {
		checked: boolean
		label: string
		disabled?: boolean
		/** Keep the label as the accessible name only. */
		hideLabel?: boolean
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
	class="flex min-h-11 items-center justify-between gap-4 rounded-xl text-base font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-55"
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
