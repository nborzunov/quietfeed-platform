<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'

	/**
	 * An Email choice. While global Email is off the input is disabled, keeps the saved
	 * value, and points to Channels.
	 */
	let {
		checked,
		label,
		caption,
		masked,
		showMaskNote = true,
		onChange,
	}: {
		checked: boolean
		label: string
		/** Short visible text when the accessible name is longer. */
		caption?: string
		/** Global Email is off. */
		masked: boolean
		showMaskNote?: boolean
		onChange: (checked: boolean) => void
	} = $props()
</script>

<span class="grid gap-1">
	<label
		class={[
			'flex min-h-11 items-center gap-3 text-base font-semibold text-ink',
			masked && 'opacity-55',
		]}
	>
		<input
			type="checkbox"
			class="size-5 rounded border-line text-accent focus:ring-accent/30"
			{checked}
			disabled={masked}
			aria-label={caption ? label : undefined}
			onchange={(event) => onChange(event.currentTarget.checked)}
		/>
		<span aria-hidden={caption ? 'true' : undefined}>{caption ?? label}</span>
	</label>
	{#if masked && showMaskNote}
		<span class="text-sm text-muted">
			{m.notify.emailOff}
			<a
				class="font-semibold text-ink underline underline-offset-4"
				href="/settings?tab=notifications#channels"
			>
				{m.notify.turnOnInChannels}
			</a>
		</span>
	{/if}
</span>
