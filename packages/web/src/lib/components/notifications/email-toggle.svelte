<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'

	/**
	 * An Email choice. While global Email is off the switch is disabled, keeps the
	 * saved value, and links to the Email setting.
	 */
	let {
		checked,
		label,
		accessibleLabel,
		masked,
		disabled = false,
		showMaskNote = true,
		emailSettingHref = '/settings?tab=notifications#channels',
		onChange,
	}: {
		checked: boolean
		label: string
		/** A fuller accessible name when the visible label is short. */
		accessibleLabel?: string
		/** Global Email is off. */
		masked: boolean
		disabled?: boolean
		showMaskNote?: boolean
		/** Where the note's link goes; on the Settings page, its own anchor. */
		emailSettingHref?: string
		onChange: (checked: boolean) => void
	} = $props()
</script>

<span class="grid gap-1">
	<ToggleSwitch
		{checked}
		{label}
		{accessibleLabel}
		disabled={masked || disabled}
		{onChange}
	/>
	{#if masked && showMaskNote}
		<span class="text-sm text-muted">
			{m.notify.emailOff}
			<a
				class="font-semibold text-ink underline underline-offset-4"
				href={emailSettingHref}
			>
				{m.notify.turnOnInChannels}
			</a>
		</span>
	{/if}
</span>
