<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Dialog } from 'bits-ui'
	import { ChecksIcon } from 'phosphor-svelte'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import { keepWhileClosing } from '#lib/components/keep-while-closing.svelte.ts'
	import { primaryButtonClass, quietButtonClass } from '#lib/reader/styles.ts'

	/**
	 * Confirms Mark all read for Notifications: a bulk change that can't be
	 * undone (DESIGN.md → Confirming writes). Not a dangerous action.
	 */
	let {
		open,
		count,
		onCancel,
		onConfirm,
	}: {
		open: boolean
		count: number
		onCancel: () => void
		onConfirm: () => void
	} = $props()

	/** Confirming sets the count to 0 at once; the title keeps it while the dialog closes. */
	const shownCount = keepWhileClosing(() => (open && count > 0 ? count : null))
</script>

<ConfirmDialog
	{open}
	onOpenChange={(next) => {
		if (!next) onCancel()
	}}
	title={m.notifyFeed.markAllTitle(shownCount.current ?? count)}
	description={m.notifyFeed.markAllDescription}
	onSubmit={onConfirm}
>
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass}>
			{m.notifyFeed.keepUnread}
		</Dialog.Close>
		<button type="submit" class={primaryButtonClass}>
			<span>{m.notifyFeed.markAllRead}</span>
			<ChecksIcon size={17} aria-hidden="true" />
		</button>
	</div>
</ConfirmDialog>
