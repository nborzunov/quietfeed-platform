<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { TrashIcon } from 'phosphor-svelte'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import { dangerButtonClass } from '#lib/reader/styles.ts'

	let {
		notifyCount,
		disabled,
		onTurnOffAll,
	}: {
		/** Subscriptions whose saved Notify is on. */
		notifyCount: number
		disabled: boolean
		onTurnOffAll: () => void
	} = $props()
</script>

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
