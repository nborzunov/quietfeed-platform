<script lang="ts">
	import { Dialog, DropdownMenu } from 'bits-ui'
	import { DotsThreeIcon, TrashIcon } from 'phosphor-svelte'
	import { primaryButtonClass, quietButtonClass } from '#lib/reader/styles.ts'

	let {
		disabled,
		label = 'Subscription actions',
		sourceName = 'this subscription',
		onUnsubscribe
	}: {
		disabled: boolean
		label?: string
		sourceName?: string
		onUnsubscribe: () => void
	} = $props()

	let confirmOpen = $state(false)

	function confirmUnsubscribe() {
		confirmOpen = false
		onUnsubscribe()
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class="grid size-11 place-items-center rounded-xl text-muted transition-[background-color,color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-accent-soft hover:text-accent active:scale-[0.98] disabled:opacity-45"
		aria-label={label}
		{disabled}
	>
		<DotsThreeIcon size={18} weight="regular" aria-hidden="true" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			side="bottom"
			align="end"
			sideOffset={6}
			class="z-50 min-w-44 rounded-2xl border border-line/70 bg-reader p-1.5 shadow-[0_18px_42px_-24px_rgba(24,24,27,0.38)]"
		>
			<DropdownMenu.Item
				class="min-h-11 rounded-xl px-3 py-2 text-base font-semibold text-accent outline-none data-highlighted:bg-accent-soft"
				onSelect={() => (confirmOpen = true)}
				{disabled}
			>
				Unsubscribe
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>

<Dialog.Root open={confirmOpen} onOpenChange={(open) => (confirmOpen = open)}>
	<Dialog.Portal>
		<Dialog.Overlay class="modal-backdrop fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm" />
		<Dialog.Content
			class="modal-panel fixed top-1/2 left-1/2 z-50 w-[min(30rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 rounded-[2rem] border border-line/70 bg-canvas p-1.5 shadow-[0_28px_72px_-34px_rgba(24,24,27,0.42)] outline-none"
		>
			<div class="rounded-[calc(2rem-0.375rem)] bg-reader p-5 sm:p-7">
				<Dialog.Title level={2} class="text-xl font-bold leading-tight text-ink sm:text-2xl">
					Unsubscribe from {sourceName}?
				</Dialog.Title>
				<Dialog.Description class="mt-3 text-base leading-relaxed text-muted">
					This subscription will be removed from your list. You can add it again later.
				</Dialog.Description>
				<div class="mt-7 flex flex-wrap justify-end gap-2.5">
					<Dialog.Close type="button" class={quietButtonClass}>Keep subscription</Dialog.Close>
					<button type="button" class={primaryButtonClass} disabled={disabled} onclick={confirmUnsubscribe}>
						<span>Unsubscribe</span>
						<TrashIcon size={17} weight="regular" aria-hidden="true" />
					</button>
				</div>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
