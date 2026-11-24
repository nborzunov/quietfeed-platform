<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import EmailCheckbox from './email-checkbox.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'

	/** Notify choices for one Subscription: Notify, in-app (always on) and Email. */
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
	<label
		class="flex min-h-11 items-center gap-3 text-base font-semibold text-ink"
	>
		<input
			type="checkbox"
			class="size-5 rounded border-line text-accent"
			checked
			disabled
		/>
		<span>{m.notify.inAppLocked}</span>
	</label>
	<EmailCheckbox
		checked={email}
		label={m.notify.emailMe}
		masked={!emailEnabled || disabled}
		showMaskNote={!emailEnabled}
		onChange={onEmailChange}
	/>
</div>
