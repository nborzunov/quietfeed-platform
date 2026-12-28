<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import type { Channels } from '#lib/notifications/rules.ts'
	import ChannelToggle from './channel-toggle.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'

	/**
	 * Notify choices for one Subscription: Notify, in-app (always on), Push and Email.
	 * Used by the reader's Notify popover, where each change applies at once.
	 */
	let {
		notify,
		email,
		push,
		channels,
		disabled,
		onNotifyChange,
		onEmailChange,
		onPushChange,
	}: {
		notify: boolean
		email: boolean
		push: boolean
		/** The global channels. */
		channels: Channels
		disabled: boolean
		onNotifyChange: (notify: boolean) => void
		onEmailChange: (email: boolean) => void
		onPushChange: (push: boolean) => void
	} = $props()
</script>

<div class="grid gap-1">
	<ToggleSwitch
		checked={notify}
		label={m.notify.notifyMe}
		{disabled}
		onChange={onNotifyChange}
	/>
	<ToggleSwitch checked label={m.notify.inAppLocked} disabled />
	{#if channels.push !== null}
		<ChannelToggle
			channel="push"
			checked={push}
			label={m.notify.pushOption}
			masked={!channels.push}
			{disabled}
			onChange={onPushChange}
		/>
	{/if}
	<ChannelToggle
		channel="email"
		checked={email}
		label={m.notify.emailMe}
		masked={!channels.email}
		{disabled}
		onChange={onEmailChange}
	/>
</div>
