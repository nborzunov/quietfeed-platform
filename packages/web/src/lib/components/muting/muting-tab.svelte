<script lang="ts">
	import { Dialog, DropdownMenu } from 'bits-ui'
	import {
		DotsThreeIcon,
		PencilSimpleIcon,
		PlusIcon,
		TrashIcon,
	} from 'phosphor-svelte'
	import type { MuteRule } from '#lib/api.ts'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import { keepWhileClosing } from '#lib/components/keep-while-closing.svelte.ts'
	import LoadError from '#lib/components/load-error.svelte'
	import { messages as m } from '#lib/i18n/en.ts'
	import { scopeText, type MutingState } from '#lib/muting/state.ts'
	import {
		dangerButtonClass,
		dangerMenuItemClass,
		iconButtonClass,
		menuClass,
		menuItemClass,
		quietButtonClass,
		settingsListClass,
	} from '#lib/reader/styles.ts'
	import { formatWhen } from '#lib/reader/text.ts'

	/** Settings → Muting: every Mute rule, newest first. */
	let {
		view,
		onRetry,
		onNew,
		onEdit,
		onDelete,
		onCancelDelete,
		onConfirmDelete,
	}: {
		view: MutingState
		onRetry: () => void
		onNew: () => void
		onEdit: (rule: MuteRule) => void
		onDelete: (rule: MuteRule) => void
		onCancelDelete: () => void
		onConfirmDelete: () => void
	} = $props()

	const deleting = keepWhileClosing(() => view.deleting)

	function ends(rule: MuteRule): string {
		if (!rule.expiresAt) return m.muting.durations.forever
		const day = formatWhen(rule.expiresAt)
		return rule.expired ? m.muting.expiredOn(day) : m.muting.until(day)
	}
</script>

<div
	class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8"
>
	<p class="max-w-prose leading-relaxed text-muted">{m.muting.description}</p>
	<button type="button" class="{quietButtonClass} shrink-0" onclick={onNew}>
		<PlusIcon size={18} aria-hidden="true" />
		{m.muting.newRule}
	</button>
</div>
{#if view.error && !view.rules}
	<LoadError class="mt-6" message={view.error} busy={false} {onRetry} />
{:else if view.rules?.length === 0}
	<p class="mt-6 text-muted">{m.muting.noRules}</p>
{:else if view.rules}
	<div class="mt-6 {settingsListClass}" data-mute-rules>
		{#each view.rules as rule (rule.id)}
			<div class="flex items-center" data-mute-rule>
				<div class="min-w-0 flex-1 p-5 pr-2">
					<h2 class="font-semibold break-words text-ink">
						{m.muting.quoted(rule.phrase)}
					</h2>
					<p class="mt-1 text-sm leading-relaxed text-muted">
						{m.muting.summary([
							m.muting.fields[rule.field],
							scopeText(rule),
							ends(rule),
							m.muting.mutedCount(rule.mutedCount),
						])}
					</p>
				</div>
				<div class="pr-3">
					<DropdownMenu.Root>
						<DropdownMenu.Trigger
							class={iconButtonClass}
							aria-label={m.muting.actionsFor(rule.phrase)}
							disabled={view.busy}
						>
							<DotsThreeIcon size={24} aria-hidden="true" />
						</DropdownMenu.Trigger>
						<DropdownMenu.Portal>
							<DropdownMenu.Content
								class={menuClass}
								align="end"
								sideOffset={6}
							>
								<DropdownMenu.Item
									class={menuItemClass}
									onSelect={() => onEdit(rule)}
								>
									<PencilSimpleIcon size={18} aria-hidden="true" />
									{m.muting.edit}
								</DropdownMenu.Item>
								<DropdownMenu.Separator class="my-1 h-px bg-line/70" />
								<DropdownMenu.Item
									class={dangerMenuItemClass}
									onSelect={() => onDelete(rule)}
								>
									<TrashIcon size={18} aria-hidden="true" />
									{m.muting.deleteRule}
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Portal>
					</DropdownMenu.Root>
				</div>
			</div>
		{/each}
	</div>
{/if}

<ConfirmDialog
	open={view.deleting !== null}
	onOpenChange={(open) => {
		if (!open) onCancelDelete()
	}}
	title={m.muting.deleteConfirm(deleting.current?.phrase ?? '')}
	description={m.muting.deleteDescription(deleting.current?.mutedCount ?? 0)}
	onSubmit={onConfirmDelete}
>
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass}>
			{m.muting.keepRule}
		</Dialog.Close>
		<button type="submit" class={dangerButtonClass}>
			<span>{m.muting.deleteRule}</span>
			<TrashIcon size={17} aria-hidden="true" />
		</button>
	</div>
</ConfirmDialog>
