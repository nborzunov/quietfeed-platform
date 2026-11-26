<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { TrashIcon } from 'phosphor-svelte'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import { dangerButtonClass } from '#lib/reader/styles.ts'

	let {
		notifyCount,
		blocked,
		onTurnOffAll,
	}: {
		/** Subscriptions whose saved Notify is on. */
		notifyCount: number
		/** The tab has unsaved changes: save or discard them first. */
		blocked: boolean
		onTurnOffAll: () => void
	} = $props()
</script>

<SettingsRow
	id="turn-off-all"
	title={m.notify.turnOffAll}
	description={m.notify.turnOffAllDescription}
>
	<div class="grid gap-2 sm:justify-items-end">
		<button
			type="button"
			class="{dangerButtonClass} w-full sm:w-auto"
			aria-describedby={blocked
				? 'turn-off-all-description turn-off-all-blocked'
				: 'turn-off-all-description'}
			disabled={blocked || notifyCount === 0}
			onclick={onTurnOffAll}
		>
			<TrashIcon size={18} aria-hidden="true" />
			<span>{m.notify.turnOffAllButton}</span>
		</button>
		{#if blocked}
			<p id="turn-off-all-blocked" class="text-sm text-muted">
				{m.notify.turnOffAllUnsaved}
			</p>
		{/if}
	</div>
</SettingsRow>
