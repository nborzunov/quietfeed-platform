<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Dialog } from 'bits-ui'
	import { XIcon } from 'phosphor-svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import type { ShortcutListGroup } from '#lib/shortcuts/list.ts'
	import {
		iconButtonClass,
		dialogBodyClass,
		dialogPanelClass,
	} from '#lib/reader/styles.ts'

	/** Every shortcut with its current key, grouped by area (opened by `?` and the account menu). */
	let {
		open,
		groups,
		settingsHref,
		onOpenChange,
	}: {
		open: boolean
		groups: ShortcutListGroup[]
		settingsHref: string
		onOpenChange: (open: boolean) => void
	} = $props()
	let closeButton = $state<HTMLButtonElement | null>(null)
</script>

<Dialog.Root {open} {onOpenChange}>
	<Dialog.Portal>
		<Dialog.Overlay
			class="modal-backdrop fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm"
		/>
		<Dialog.Content
			class="{dialogPanelClass} w-[min(44rem,calc(100vw-1.5rem))] overflow-y-auto"
			data-shortcut-list
			onOpenAutoFocus={(event) => {
				// Start on the close action, not the Settings link in the description.
				event.preventDefault()
				closeButton?.focus()
			}}
		>
			<div class="{dialogBodyClass} p-5 sm:p-8">
				<div class="flex items-start justify-between gap-4">
					<div>
						<Dialog.Title
							level={2}
							class="text-2xl font-bold leading-tight text-ink"
						>
							{m.shortcuts.title}
						</Dialog.Title>
						<Dialog.Description class="mt-2 text-base text-muted">
							<a
								class="underline underline-offset-4 transition-colors duration-(--duration-control) ease-control hover:text-ink"
								href={settingsHref}
								onclick={() => onOpenChange(false)}
							>
								{m.shortcuts.listDescription}
							</a>
						</Dialog.Description>
					</div>
					<Dialog.Close
						bind:ref={closeButton}
						class={iconButtonClass}
						aria-label={m.shortcuts.close}
					>
						<XIcon size={20} weight="regular" aria-hidden="true" />
					</Dialog.Close>
				</div>
				<div class="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2">
					{#each groups as group (group.group)}
						<section aria-labelledby="shortcut-group-{group.group}">
							<h3
								id="shortcut-group-{group.group}"
								class="text-xs font-semibold tracking-widest text-muted uppercase"
							>
								{group.label}
							</h3>
							<ul class="mt-2">
								{#each group.rows as row (row.id)}
									<li
										class="flex min-h-10 items-center justify-between gap-4 border-b border-line/50 py-1.5 text-sm text-ink"
										data-shortcut-row={row.id}
									>
										<span>{row.label}</span>
										{#if 'range' in row.keys}
											<KeyHint
												range={row.keys.range}
												variant="surface"
												announce
											/>
										{:else if row.keys.binding}
											<KeyHint
												binding={row.keys.binding}
												variant="surface"
												announce
											/>
										{:else}
											<span class="text-muted">{m.shortcuts.noKey}</span>
										{/if}
									</li>
								{/each}
							</ul>
						</section>
					{/each}
				</div>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
