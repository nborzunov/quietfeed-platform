<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'

	let {
		email,
		disabled,
		onEmailChange,
	}: {
		email: boolean
		disabled: boolean
		onEmailChange: (email: boolean) => void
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
