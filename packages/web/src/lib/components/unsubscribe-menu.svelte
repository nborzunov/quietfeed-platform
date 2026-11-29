<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Dialog, DropdownMenu } from 'bits-ui'
	import { BellIcon, DotsThreeIcon, TrashIcon } from 'phosphor-svelte'
	import ConfirmDialog from './confirm-dialog.svelte'
	import MoveToMenu from './topics/move-to-menu.svelte'
	import type { MoveTarget } from '#lib/topics/tree.ts'
	import {
		iconButtonClass,
		dangerButtonClass,
		dangerMenuItemClass,
		menuClass,
		menuItemClass,
		quietButtonClass,
	} from '#lib/reader/styles.ts'

	let {
		disabled,
		label = m.subscriptionActions,
		sourceName = m.thisSubscription,
		onUnsubscribe,
		onNotifications,
		move,
	}: {
		disabled: boolean
		label?: string
		sourceName?: string
		onUnsubscribe: () => void
		/** Adds a Notifications item that opens the Notify popover. */
		onNotifications?: () => void
		/** Adds Move to… (the Subscriptions column, where Topics show). */
		move?: {
			targets: MoveTarget[]
			onMove: (parentId: string | null) => void
			onNewTopic: () => void
		}
	} = $props()

	let confirmOpen = $state(false)
	/** "New Topic…" edits in place: focus stays off the trigger when the menu closes. */
	let editing = false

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
			class={menuClass}
			onCloseAutoFocus={(event) => {
				if (editing) event.preventDefault()
				editing = false
			}}
		>
			{#if onNotifications}
				<DropdownMenu.Item
					class={menuItemClass}
					onSelect={onNotifications}
					{disabled}
				>
					<BellIcon size={18} aria-hidden="true" />
					{m.notify.notificationsMenu}
				</DropdownMenu.Item>
			{/if}
			{#if move}
				<MoveToMenu
					targets={move.targets}
					rootLabel={m.topics.noTopic}
					{disabled}
					onMove={move.onMove}
					onNewTopic={() => {
						editing = true
						move?.onNewTopic()
					}}
				/>
				<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
			{/if}
			<DropdownMenu.Item
				class={dangerMenuItemClass}
				onSelect={() => (confirmOpen = true)}
				{disabled}
			>
				<TrashIcon size={18} aria-hidden="true" />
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
