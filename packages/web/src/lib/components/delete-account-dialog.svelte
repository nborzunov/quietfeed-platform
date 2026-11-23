<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Dialog } from 'bits-ui'
	import { TrashIcon } from 'phosphor-svelte'
	import ConfirmDialog from './confirm-dialog.svelte'
	import {
		fieldClass,
		dangerButtonClass,
		quietButtonClass,
	} from '#lib/reader/styles.ts'

	let {
		open,
		email,
		confirmation,
		confirmed,
		deleting,
		message,
		onOpenChange,
		onConfirmationChange,
		onConfirm,
	}: {
		open: boolean
		email: string
		confirmation: string
		confirmed: boolean
		deleting: boolean
		message: string
		onOpenChange: (open: boolean) => void
		onConfirmationChange: (value: string) => void
		onConfirm: () => void
	} = $props()
</script>

<ConfirmDialog
	{open}
	{onOpenChange}
	title={m.deleteAccountQuestion}
	description={m.deleteAccountDescription}
	onSubmit={onConfirm}
>
	<label for="delete-confirmation" class="mt-6 block font-semibold">
		{m.typeEmailToConfirm(email)}
	</label>
	<input
		id="delete-confirmation"
		class="{fieldClass} mt-2"
		type="email"
		autocomplete="off"
		spellcheck="false"
		value={confirmation}
		disabled={deleting}
		oninput={(event) => onConfirmationChange(event.currentTarget.value)}
	/>
	{#if message}
		<p role="alert" class="mt-3 text-sm font-semibold text-accent">
			{message}
		</p>
	{/if}
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass} disabled={deleting}>
			{m.keepAccount}
		</Dialog.Close>
		<button
			type="submit"
			class={dangerButtonClass}
			disabled={!confirmed || deleting}
		>
			<span>{deleting ? m.deleting : m.deletePermanently}</span>
			<TrashIcon size={17} weight="regular" aria-hidden="true" />
		</button>
	</div>
</ConfirmDialog>
