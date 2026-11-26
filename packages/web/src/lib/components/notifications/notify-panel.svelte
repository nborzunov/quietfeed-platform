<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import EmailToggle from './email-toggle.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'

	/**
	 * Notify choices for one Subscription: Notify, in-app (always on) and Email.
	 * Used by the reader's Notify popover, where each change applies at once.
	 */
	let {
		notify,
		email,
		emailEnabled,
		disabled,
		onNotifyChange,
		onEmailChange,
	}: {
		notify: boolean
		email: boolean
		/** The global Email channel. */
		emailEnabled: boolean
		disabled: boolean
		onNotifyChange: (notify: boolean) => void
		onEmailChange: (email: boolean) => void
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
	<EmailToggle
		checked={email}
		label={m.notify.emailMe}
		masked={!emailEnabled}
		{disabled}
		onChange={onEmailChange}
	/>
</div>
