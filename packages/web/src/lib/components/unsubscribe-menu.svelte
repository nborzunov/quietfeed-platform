<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Dialog, DropdownMenu } from 'bits-ui'
	import { BellIcon, DotsThreeIcon, TrashIcon } from 'phosphor-svelte'
	import ConfirmDialog from './confirm-dialog.svelte'
	import {
		iconButtonClass,
		dangerButtonClass,
		quietButtonClass,
	} from '#lib/reader/styles.ts'

	let {
		disabled,
		label = m.subscriptionActions,
		sourceName = m.thisSubscription,
		onUnsubscribe,
		onNotifications,
	}: {
		disabled: boolean
		label?: string
		sourceName?: string
		onUnsubscribe: () => void
		/** Adds a Notifications item that opens the Notify popover. */
		onNotifications?: () => void
	} = $props()

	let confirmOpen = $state(false)

	function confirmUnsubscribe() {
		confirmOpen = false
		onUnsubscribe()
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger class={iconButtonClass} aria-label={label} {disabled}>
		<DotsThreeIcon size={24} weight="regular" aria-hidden="true" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			side="bottom"
			align="end"
			sideOffset={6}
			class="z-50 min-w-44 rounded-2xl border border-line/70 bg-reader p-1.5 shadow-[0_18px_42px_-24px_rgba(24,24,27,0.38)]"
		>
			{#if onNotifications}
				<DropdownMenu.Item
					class="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-base font-semibold text-ink outline-none data-highlighted:bg-hover"
					onSelect={onNotifications}
					{disabled}
				>
					<BellIcon size={18} aria-hidden="true" />
					{m.notify.notificationsMenu}
				</DropdownMenu.Item>
			{/if}
			<DropdownMenu.Item
				class="min-h-11 rounded-xl px-3 py-2 text-base font-semibold text-danger outline-none data-highlighted:bg-hover"
				onSelect={() => (confirmOpen = true)}
				{disabled}
			>
				{m.unsubscribe}
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>

<ConfirmDialog
	open={confirmOpen}
	onOpenChange={(open) => (confirmOpen = open)}
	title={m.unsubscribeConfirm(sourceName)}
	description={m.unsubscribeDescription}
	onSubmit={confirmUnsubscribe}
>
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass}>
			{m.keepSubscription}
		</Dialog.Close>
		<button type="submit" class={dangerButtonClass} {disabled}>
			<span>{m.unsubscribe}</span>
			<TrashIcon size={17} weight="regular" aria-hidden="true" />
		</button>
	</div>
</ConfirmDialog>
