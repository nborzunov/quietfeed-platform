<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { primaryButtonClass, quietButtonClass } from '#lib/reader/styles.ts'
	import type { SaveStatus } from '#lib/notifications/state.ts'

	/** A Settings tab's Save and Discard, with what is unsaved, saving or saved. */
	let {
		dirty,
		status,
		message,
		onSave,
		onDiscard,
	}: {
		dirty: boolean
		status: SaveStatus
		/** Why the last Save failed. */
		message: string
		onSave: () => void
		onDiscard: () => void
	} = $props()

	let saving = $derived(status === 'saving')
	let note = $derived(
		saving
			? m.saveBar.saving
			: status === 'error'
				? m.saveBar.failed(message)
				: dirty
					? m.saveBar.unsaved
					: status === 'saved'
						? m.saveBar.saved
						: '',
	)
</script>

<div
	class="sticky bottom-0 z-10 mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line/70 bg-canvas py-4"
	data-save-bar
>
	{#if status === 'error'}
		<p
			class="w-full min-w-0 text-sm font-semibold text-accent sm:mr-auto sm:w-auto"
			role="alert"
		>
			{note}
		</p>
	{:else}
		<!-- Always present so the change is announced; hidden visually while empty. -->
		<p
			class={note
				? 'w-full min-w-0 text-sm font-semibold text-muted sm:mr-auto sm:w-auto'
				: 'sr-only'}
			role="status"
		>
			{note}
		</p>
	{/if}
	<button
		type="button"
		class="{quietButtonClass} flex-1 sm:ml-auto sm:flex-none"
		disabled={!dirty || saving}
		onclick={onDiscard}
	>
		{m.saveBar.discard}
	</button>
	<button
		type="button"
		class="{primaryButtonClass} flex-1 sm:flex-none"
		disabled={!dirty || saving}
		onclick={onSave}
	>
		{saving ? m.saveBar.saving : m.saveBar.save}
	</button>
</div>
