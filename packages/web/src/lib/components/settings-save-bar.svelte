<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { primaryButtonClass, quietButtonClass } from '#lib/reader/styles.ts'
	import type { ScopeSave } from '#lib/notifications/state.ts'

	/** A Settings tab's Save and Discard, with what is unsaved, saving or saved. */
	let {
		save,
		onSave,
		onDiscard,
	}: {
		/** Unsaved changes, the last Save's outcome and why it failed. */
		save: ScopeSave
		onSave: () => void
		onDiscard: () => void
	} = $props()

	let saving = $derived(save.status === 'saving')
	let failed = $derived(
		save.status === 'failed' || save.status === 'partly-saved',
	)
	let note = $derived.by(() => {
		if (saving) return m.saveBar.saving
		if (save.status === 'failed') return m.saveBar.failedAll(save.message)
		if (save.status === 'partly-saved')
			return m.saveBar.failedSome(save.message)
		if (save.dirty) return m.saveBar.unsaved
		if (save.status === 'saved') return m.saveBar.saved
		return ''
	})
</script>

<div
	class="sticky bottom-0 z-10 mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line/70 bg-canvas py-4"
	data-save-bar
>
	{#if failed}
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
		disabled={!save.dirty || saving}
		onclick={onDiscard}
	>
		{m.saveBar.discard}
	</button>
	<button
		type="button"
		class="{primaryButtonClass} flex-1 sm:flex-none"
		disabled={!save.dirty || saving}
		onclick={onSave}
	>
		{saving ? m.saveBar.saving : m.saveBar.save}
	</button>
</div>
