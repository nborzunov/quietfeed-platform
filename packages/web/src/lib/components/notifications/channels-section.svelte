<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { TrashIcon } from 'phosphor-svelte'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import { dangerButtonClass } from '#lib/reader/styles.ts'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'

	let {
		email,
		notifyCount,
		disabled,
		onEmailChange,
		onTurnOffAll,
	}: {
		email: boolean
		/** Subscriptions that currently have Notify on. */
		notifyCount: number
		disabled: boolean
		onEmailChange: (email: boolean) => void
		onTurnOffAll: () => void
	} = $props()
</script>

<SettingsRow
	id="email-channel"
	title={m.notify.emailChannel}
	description={m.notify.emailChannelDescription}
>
	<ToggleSwitch
		checked={email}
		label={m.notify.emailChannel}
		hideLabel
		{disabled}
		onChange={onEmailChange}
	/>
</SettingsRow>
<SettingsRow
	id="turn-off-all"
	title={m.notify.turnOffAll}
	description={m.notify.turnOffAllDescription}
>
	<button
		type="button"
		class="{dangerButtonClass} w-full sm:w-auto"
		aria-describedby="turn-off-all-description"
		disabled={disabled || notifyCount === 0}
		onclick={onTurnOffAll}
	>
		<TrashIcon size={18} aria-hidden="true" />
		<span>{m.notify.turnOffAllButton}</span>
	</button>
</SettingsRow>
