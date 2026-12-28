<script lang="ts">
	import type { Channel } from '#lib/notifications/rules.ts'
	import ChannelMaskNote from './channel-mask-note.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'

	/**
	 * An Email or Push choice. While that channel is off for the account the switch
	 * is disabled, keeps the saved value, and links to the channels.
	 */
	let {
		channel,
		checked,
		label,
		accessibleLabel,
		masked,
		disabled = false,
		showMaskNote = true,
		channelsHref = '/settings?tab=notifications#channels',
		onChange,
	}: {
		channel: Channel
		checked: boolean
		label: string
		/** A fuller accessible name when the visible label is short. */
		accessibleLabel?: string
		/** The channel is off for the account. */
		masked: boolean
		disabled?: boolean
		showMaskNote?: boolean
		/** Where the note's link goes; on the Settings page, its own anchor. */
		channelsHref?: string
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
		<ChannelMaskNote {channel} href={channelsHref} />
	{/if}
</span>
