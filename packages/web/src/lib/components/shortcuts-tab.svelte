<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Dialog } from 'bits-ui'
	import { ArrowCounterClockwiseIcon, WarningCircleIcon } from 'phosphor-svelte'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import Tip from '#lib/components/tip.svelte'
	import { bindingText, type KeyPress } from '#lib/shortcuts/keys.ts'
	import type { shortcutSettingsGroups } from '#lib/shortcuts/list.ts'
	import type { ShortcutActionId, ShortcutView } from '#lib/shortcuts/state.ts'
	import {
		dangerButtonClass,
		iconButtonClass,
		quietButtonClass,
		settingsListClass,
	} from '#lib/reader/styles.ts'

	/**
	 * Settings → Shortcuts: one list per group. Clicking a row's key records a
	 * new one; each change saves at once, so the tab has no save bar.
	 */
	let {
		view,
		groups,
		onStartRecording,
		onCancelRecording,
		onRecordKey,
		onReset,
		onResetAllOpen,
		onResetAllConfirm,
	}: {
		view: ShortcutView
		groups: ReturnType<typeof shortcutSettingsGroups>
		onStartRecording: (action: ShortcutActionId) => void
		onCancelRecording: () => void
		onRecordKey: (press: KeyPress & { preventDefault: () => void }) => void
		onReset: (action: ShortcutActionId) => void
		onResetAllOpen: (open: boolean) => void
		onResetAllConfirm: () => void
	} = $props()

	const bindingClass =
		'inline-flex min-h-10 min-w-28 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors duration-(--duration-control) ease-control disabled:opacity-45'
</script>

<div class="mt-6 grid gap-6">
	{#if view.message && !view.resetAllOpen}
		<p role="alert" class="text-sm font-semibold text-accent">{view.message}</p>
	{/if}
	{#each groups as group (group.group)}
		<section aria-labelledby="shortcuts-{group.group}">
			<h2
				id="shortcuts-{group.group}"
				class="px-1 text-xs font-semibold tracking-widest text-muted uppercase"
			>
				{group.label}
			</h2>
			<div class="mt-2 {settingsListClass}">
				{#each group.actions as action (action.id)}
					{@const binding = action.binding}
					{@const recording = view.recording?.action === action.id}
					{@const refusal =
						view.refusal?.action === action.id ? view.refusal.message : ''}
					{@const changed = action.changed}
					{@const rowId = `shortcut-${action.id.replace('.', '-')}`}
					<SettingsRow id={rowId} title={action.label} level={3}>
						{#snippet note()}
							{#if refusal}
								<p
									class="flex items-center gap-1.5 font-semibold text-accent"
									role="alert"
								>
									<WarningCircleIcon size={16} aria-hidden="true" />{refusal}
								</p>
							{:else if changed}
								<p class="text-muted">
									{action.defaultBinding === null
										? m.shortcuts.changedFromNone
										: m.shortcuts.changed(bindingText(action.defaultBinding))}
								</p>
							{/if}
						{/snippet}
						<div class="flex items-center gap-1 sm:justify-end">
							<button
								type="button"
								class={[
									bindingClass,
									recording
										? 'border-accent bg-reader ring-2 ring-accent/25'
										: 'border-line hover:bg-hover',
								]}
								aria-label={m.shortcuts.changeKey(
									action.label,
									bindingText(binding),
								)}
								aria-describedby={refusal || changed
									? `${rowId}-note`
									: undefined}
								aria-pressed={recording}
								aria-disabled={view.saving === action.id}
								disabled={view.saving !== null && view.saving !== action.id}
								data-shortcut-binding={action.id}
								onclick={() =>
									recording ? onCancelRecording() : onStartRecording(action.id)}
								onkeydown={(event) => {
									if (recording) onRecordKey(event)
								}}
								onblur={() => {
									if (recording) onCancelRecording()
								}}
							>
								{#if recording}
									<span class="size-2 rounded-full bg-accent" aria-hidden="true"
									></span>
									<span class="text-ink">{m.shortcuts.recording}</span>
									<span class="font-normal text-muted">
										{m.shortcuts.recordingCancel}
									</span>
								{:else if binding}
									<KeyHint {binding} variant="surface" />
								{:else}
									<span class="text-muted">{m.shortcuts.noKey}</span>
								{/if}
							</button>
							{#if changed && !recording}
								<Tip
									content={action.defaultBinding === null
										? m.shortcuts.removeKey
										: m.shortcuts.resetTo(bindingText(action.defaultBinding))}
								>
									{#snippet trigger({ props })}<button
											{...props}
											type="button"
											class={iconButtonClass}
											aria-label={action.defaultBinding === null
												? m.shortcuts.removeKeyAction(action.label)
												: m.shortcuts.resetAction(
														action.label,
														bindingText(action.defaultBinding),
													)}
											disabled={view.saving !== null}
											onclick={() => onReset(action.id)}
										>
											<ArrowCounterClockwiseIcon size={18} aria-hidden="true" />
										</button>{/snippet}
								</Tip>
							{/if}
						</div>
					</SettingsRow>
				{/each}
			</div>
		</section>
	{/each}
	<div class={settingsListClass}>
		<SettingsRow id="reset-all-shortcuts" title={m.shortcuts.resetAll}>
			<button
				type="button"
				class="{dangerButtonClass} w-full sm:w-auto"
				disabled={view.changedCount === 0 || view.saving !== null}
				onclick={() => onResetAllOpen(true)}
			>
				<ArrowCounterClockwiseIcon size={18} aria-hidden="true" />
				<span>{m.shortcuts.resetAllButton}</span>
			</button>
		</SettingsRow>
	</div>
</div>
<ConfirmDialog
	open={view.resetAllOpen}
	onOpenChange={onResetAllOpen}
	title={m.shortcuts.resetAllTitle}
	description={m.shortcuts.resetAllDescription(view.changedCount)}
	onSubmit={onResetAllConfirm}
>
	{#if view.message}
		<p role="alert" class="mt-4 text-sm font-semibold text-accent">
			{view.message}
		</p>
	{/if}
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass}>
			{m.shortcuts.keepShortcuts}
		</Dialog.Close>
		<button
			type="submit"
			class={dangerButtonClass}
			disabled={view.saving === 'all'}
		>
			<ArrowCounterClockwiseIcon size={18} aria-hidden="true" />
			<span>
				{view.saving === 'all'
					? m.shortcuts.resetting
					: m.shortcuts.resetAllButton}
			</span>
		</button>
	</div>
</ConfirmDialog>
