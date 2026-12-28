<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'
	import type { Channels } from '#lib/notifications/rules.ts'
	import type { PushViewState } from '#lib/push/state.ts'
	import type { PushActions } from './push-actions.ts'
	import PushChannelRows from './push-channel-rows.svelte'

	let {
		channels,
		push,
		pushActions,
		onEmailChange,
	}: {
		channels: Channels
		push: PushViewState
		pushActions: PushActions
		onEmailChange: (email: boolean) => void
	} = $props()
</script>

<SettingsRow
	id="email-channel"
	title={m.notify.emailChannel}
	description={m.notify.emailChannelDescription}
>
	<ToggleSwitch
		checked={channels.email}
		label={m.notify.emailChannel}
		hideLabel
		onChange={onEmailChange}
	/>
</SettingsRow>
{#if channels.push !== null}
	<PushChannelRows enabled={channels.push} view={push} actions={pushActions} />
{/if}
