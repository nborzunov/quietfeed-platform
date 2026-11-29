<script lang="ts">
	import { dialogBodyClass, dialogPanelClass } from '#lib/reader/styles.ts'
	import { Dialog } from 'bits-ui'
	import type { Snippet } from 'svelte'

	/** Shared shell for confirming a consequential action (unsubscribe, delete account). */
	let {
		open,
		title,
		description,
		onOpenChange,
		onSubmit,
		children,
	}: {
		open: boolean
		title: string
		description: string
		onOpenChange: (open: boolean) => void
		onSubmit: () => void
		children: Snippet
	} = $props()
</script>

<Dialog.Root {open} {onOpenChange}>
	<Dialog.Portal>
		<Dialog.Overlay
			class="modal-backdrop fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm"
		/>
		<Dialog.Content
			class="{dialogPanelClass} w-[min(30rem,calc(100vw-1.5rem))] overflow-y-auto"
		>
			<form
				class="{dialogBodyClass} p-5 sm:p-7"
				onsubmit={(event) => {
					event.preventDefault()
					onSubmit()
				}}
			>
				<Dialog.Title
					level={2}
					class="text-xl font-bold leading-tight text-ink sm:text-2xl"
				>
					{title}
				</Dialog.Title>
				<Dialog.Description class="mt-3 text-base leading-relaxed text-muted">
					{description}
				</Dialog.Description>
				{@render children()}
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
