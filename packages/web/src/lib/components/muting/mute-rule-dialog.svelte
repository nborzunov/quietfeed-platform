<script lang="ts">
	import { Dialog } from 'bits-ui'
	import { XIcon } from 'phosphor-svelte'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import { messages as m } from '#lib/i18n/en.ts'
	import type {
		DurationChoice,
		MuteDraft,
		MuteForm,
	} from '#lib/muting/state.ts'
	import {
		dialogBodyClass,
		dialogPanelClass,
		fieldClass,
		iconButtonClass,
		primaryButtonClass,
		quietButtonClass,
	} from '#lib/reader/styles.ts'
	import { formatWhen } from '#lib/reader/text.ts'

	/** The Mute rule form, from Settings, a Post's menu or a Subscription's. */
	let {
		form,
		onChange,
		onSave,
		onRequestClose,
		onKeepEditing,
		onDiscard,
	}: {
		form: MuteForm
		onChange: (change: Partial<MuteDraft>) => void
		onSave: () => void
		onRequestClose: () => void
		onKeepEditing: () => void
		onDiscard: () => void
	} = $props()

	let { rule, draft, options } = $derived(form)
	/** Nested Topics step in, as a select has no other way to show it. */
	const indent = (depth: number) => '\u2003'.repeat(depth)
	function typePhrase(event: Event & { currentTarget: HTMLInputElement }) {
		const input = event.currentTarget
		onChange({ phrase: input.value })
		// The cleaned phrase may equal the last one, which changes nothing here.
		if (input.value !== draft.phrase) input.value = draft.phrase
	}
	const labelClass = 'mb-2 block font-semibold text-ink'
</script>

<Dialog.Root
	bind:open={
		() => form.open,
		(open) => {
			if (!open) onRequestClose()
		}
	}
>
	<Dialog.Portal>
		<Dialog.Overlay
			class="modal-backdrop fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm"
		/>
		<Dialog.Content
			class="{dialogPanelClass} w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto"
			data-mute-form
		>
			<form
				class="{dialogBodyClass} p-5 sm:p-7"
				novalidate
				onsubmit={(event) => {
					event.preventDefault()
					onSave()
				}}
			>
				<div class="flex items-start justify-between gap-4">
					<Dialog.Title
						level={2}
						class="text-xl font-bold leading-tight text-ink sm:text-2xl"
					>
						{rule ? m.muting.editTitle : m.muting.newTitle}
					</Dialog.Title>
					<Dialog.Close
						type="button"
						class={iconButtonClass}
						aria-label={m.close}
					>
						<XIcon size={20} aria-hidden="true" />
					</Dialog.Close>
				</div>
				<Dialog.Description class="mt-3 text-base leading-relaxed text-muted">
					{rule ? m.muting.editDescription : m.muting.newDescription}
				</Dialog.Description>

				<div class="mt-6 grid gap-5">
					<div>
						<label for="mute-phrase" class={labelClass}>
							{m.muting.phrase}
						</label>
						<input
							id="mute-phrase"
							class={fieldClass}
							type="text"
							autocomplete="off"
							value={draft.phrase}
							oninput={typePhrase}
							disabled={form.saving}
							aria-invalid={!!form.message}
							aria-describedby={form.message
								? 'mute-message mute-phrase-hint'
								: 'mute-phrase-hint'}
						/>
						<p id="mute-phrase-hint" class="mt-2 text-sm text-muted">
							{m.muting.phraseHint}
						</p>
					</div>
					<div class="grid gap-5 sm:grid-cols-2">
						<div>
							<label for="mute-field" class={labelClass}>
								{m.muting.field}
							</label>
							<select
								id="mute-field"
								class={fieldClass}
								disabled={form.saving}
								value={draft.field}
								onchange={(event) =>
									onChange({
										field: event.currentTarget.value as MuteDraft['field'],
									})}
							>
								<option value="title">{m.muting.fields.title}</option>
								<option value="titleAndText">
									{m.muting.fields.titleAndText}
								</option>
							</select>
						</div>
						<div>
							<label for="mute-duration" class={labelClass}>
								{m.muting.duration}
							</label>
							<select
								id="mute-duration"
								class={fieldClass}
								disabled={form.saving}
								value={draft.duration}
								onchange={(event) =>
									onChange({
										duration: event.currentTarget.value as DurationChoice,
									})}
							>
								{#if rule?.expiresAt}
									<option value="keep">
										{rule.expired
											? m.muting.expiredOn(formatWhen(rule.expiresAt))
											: m.muting.until(formatWhen(rule.expiresAt))}
									</option>
								{/if}
								<option value="7d">{m.muting.durations['7d']}</option>
								<option value="30d">{m.muting.durations['30d']}</option>
								<option value="forever">{m.muting.durations.forever}</option>
							</select>
						</div>
					</div>
					<div>
						<label for="mute-scope" class={labelClass}>{m.muting.scope}</label>
						<select
							id="mute-scope"
							class={fieldClass}
							disabled={form.saving}
							value={draft.scope}
							onchange={(event) =>
								onChange({ scope: event.currentTarget.value })}
						>
							<option value="all">{m.muting.allSubscriptions}</option>
							{#if options.topics.length > 0}
								<optgroup label={m.muting.topicsGroup}>
									{#each options.topics as option (option.value)}
										<option value={option.value}>
											{indent(option.depth)}{option.label}
										</option>
									{/each}
								</optgroup>
							{/if}
							{#if options.subscriptions.length > 0}
								<optgroup label={m.subscriptions}>
									{#each options.subscriptions as option (option.value)}
										<option value={option.value}>{option.label}</option>
									{/each}
								</optgroup>
							{/if}
						</select>
					</div>
				</div>

				{#if form.message}
					<p id="mute-message" role="alert" class="mt-4 text-base text-accent">
						{form.message}
					</p>
				{/if}
				<div class="mt-7 flex flex-wrap justify-end gap-2.5">
					<button
						type="button"
						class={quietButtonClass}
						disabled={form.saving}
						onclick={onRequestClose}
					>
						{m.muting.cancel}
					</button>
					<button
						type="submit"
						class={primaryButtonClass}
						disabled={form.saving}
					>
						{#if form.saving}
							{m.muting.saving}
						{:else}
							{rule ? m.muting.saveRule : m.muting.addRule}
						{/if}
					</button>
				</div>
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
<ConfirmDialog
	open={form.discarding}
	onOpenChange={(open) => {
		if (!open) onKeepEditing()
	}}
	title={m.saveBar.leaveTitle}
	description={m.muting.discard}
	onSubmit={onDiscard}
>
	<div class="mt-7 flex flex-wrap justify-end gap-2.5">
		<Dialog.Close type="button" class={quietButtonClass}>
			{m.saveBar.keepEditing}
		</Dialog.Close>
		<button type="submit" class={primaryButtonClass}>
			{m.saveBar.discardChanges}
		</button>
	</div>
</ConfirmDialog>
