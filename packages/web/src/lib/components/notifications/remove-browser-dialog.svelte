<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Dialog } from 'bits-ui'
	import { TrashIcon } from 'phosphor-svelte'
	import type { PushDeviceView } from '#lib/api.ts'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import { keepWhileClosing } from '#lib/components/keep-while-closing.svelte.ts'
	import { deviceName } from '#lib/push/device-name.ts'
	import { dangerButtonClass, quietButtonClass } from '#lib/reader/styles.ts'

	/** Confirms that another browser stops getting push notifications. */
	let {
		device,
		busy,
		message,
		onCancel,
		onConfirm,
	}: {
		/** The browser to remove; null while closed. */
		device: PushDeviceView | null
		busy: boolean
		/** Why the last try failed. */
		message: string
		onCancel: () => void
		onConfirm: () => void
	} = $props()

	const shown = keepWhileClosing(() => device)
</script>

<ConfirmDialog
	open={device !== null}
	onOpenChange={(open) => {
		if (!open) onCancel()
	}}
	title={m.push.removeTitle(shown.current ? deviceName(shown.current) : '')}
	description={m.push.removeDescription}
	onSubmit={onConfirm}
>
	{#if message}
		<p role="alert" class="mt-4 text-sm font-semibold text-accent">{message}</p>
	{/if}
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass}>
			{m.push.keepBrowser}
		</Dialog.Close>
		<button type="submit" class={dangerButtonClass} disabled={busy}>
			<span>{busy ? m.push.removing : m.push.remove}</span>
			<TrashIcon size={17} weight="regular" aria-hidden="true" />
		</button>
	</div>
</ConfirmDialog>
