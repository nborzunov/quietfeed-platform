<script lang="ts">
	import { Dialog } from 'bits-ui'
	import { FileArrowUpIcon, XIcon } from 'phosphor-svelte'
	import { failureMessage } from '#lib/api-failure.ts'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import { messages as m } from '#lib/i18n/en.ts'
	import type { ImportState } from '#lib/imports/state.ts'
	import {
		dialogBodyClass,
		dialogPanelClass,
		iconButtonClass,
		primaryButtonClass,
		quietButtonClass,
	} from '#lib/reader/styles.ts'
	import { feedAddress } from '#lib/reader/text.ts'

	/** Importing a file of Subscriptions: pick, confirm, and the report of the latest import. */
	let {
		view,
		onRequestClose,
		onPick,
		onConfirm,
		onRetry,
		onShowReport,
		onAnother,
		onKeepEditing,
		onDiscard,
	}: {
		view: ImportState
		onRequestClose: () => void
		onPick: (file: File) => void
		onConfirm: () => void
		onRetry: () => void
		onShowReport: () => void
		onAnother: () => void
		onKeepEditing: () => void
		onDiscard: () => void
	} = $props()

	let run = $derived(view.step === 'report' ? view.run : null)
	/** Failed feeds first: they are what the reader can act on. */
	let groups = $derived(
		(['failed', 'subscribed', 'alreadySubscribed'] as const)
			.map((outcome) => ({
				outcome,
				entries: (run?.entries ?? []).filter(
					(entry) => entry.outcome === outcome,
				),
			}))
			.filter(({ entries }) => entries.length > 0),
	)
	const pickerId = $props.id()
</script>

<Dialog.Root
	bind:open={
		() => view.open,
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
		>
			<div class="{dialogBodyClass} p-5 sm:p-7">
				<div class="flex items-start justify-between gap-4">
					<Dialog.Title
						level={2}
						class="text-xl font-bold leading-tight text-ink sm:text-2xl"
					>
						{#if !run}
							{m.imports.title}
						{:else if run.finishedAt}
							{m.imports.finishedTitle}
						{:else}
							{m.imports.runningTitle}
						{/if}
					</Dialog.Title>
					<Dialog.Close class={iconButtonClass} aria-label={m.close}>
						<XIcon size={20} aria-hidden="true" />
					</Dialog.Close>
				</div>
				<Dialog.Description class="mt-3 text-base leading-relaxed text-muted">
					{#if !run}
						{m.imports.dialogDescription}
					{:else if !run.finishedAt}
						{m.imports.runningHint}
					{:else}
						{m.imports.finished(run.subscribed, run.failed)}
					{/if}
				</Dialog.Description>
				{#if !run && !view.summary}
					<p class="mt-3 text-base leading-relaxed text-muted">
						{m.imports.youtubeDescription}
					</p>
				{/if}

				{#if run && !run.finishedAt}
					<div class="mt-6" role="status">
						<p class="font-semibold text-ink tabular-nums">
							{m.imports.running(run.done, run.total)}
						</p>
						<!-- The line above says the same in words. -->
						<div
							class="mt-3 h-2 overflow-hidden rounded-full bg-line"
							aria-hidden="true"
						>
							<div
								class="h-full rounded-full bg-accent"
								style:width="{(run.done / Math.max(run.total, 1)) * 100}%"
							></div>
						</div>
					</div>
				{:else if run}
					<div class="mt-6 grid gap-6" data-import-report>
						{#each groups as { outcome, entries } (outcome)}
							<section>
								<h3 class="font-bold text-ink">
									{m.imports.outcomes[outcome](entries.length)}
								</h3>
								<ul class="mt-2 divide-y divide-line">
									{#each entries as { title, link, error } (link)}
										<li class="py-2.5">
											<p class="truncate font-semibold text-ink">
												{title ?? feedAddress(link)}
											</p>
											{#if error}
												<p class="mt-0.5 text-sm leading-relaxed text-muted">
													{failureMessage({ status: 422, code: error })}
												</p>
											{/if}
										</li>
									{/each}
								</ul>
							</section>
						{/each}
					</div>
				{:else if view.summary}
					<div class="mt-6 grid gap-2" role="status" data-import-summary>
						<p class="break-words text-sm text-muted">{view.fileName}</p>
						<p class="text-lg font-bold text-ink">
							{m.imports.summary(view.summary.feeds, view.summary.groups)}
						</p>
						{#if view.summary.alreadySubscribed > 0}
							<p class="leading-relaxed text-ink">
								{m.imports.summaryFollowed(view.summary.alreadySubscribed)}
							</p>
						{/if}
						<p class="leading-relaxed text-muted">{m.imports.summaryRules}</p>
					</div>
				{/if}

				{#if view.message}
					<p role="alert" class="mt-4 text-base text-accent">{view.message}</p>
				{/if}

				<input
					id={pickerId}
					type="file"
					class="hidden"
					accept=".opml,.xml,.csv,text/xml,text/x-opml,application/xml,text/csv"
					aria-label={m.imports.chooseFile}
					onchange={(event) => {
						const [file] = event.currentTarget.files ?? []
						if (file) onPick(file)
						// The same file can be picked again after it was changed.
						event.currentTarget.value = ''
					}}
				/>
				{#if !run || run.finishedAt}
					<div class="mt-7 flex flex-wrap justify-end gap-2.5">
						{#if run}
							<button
								type="button"
								class={quietButtonClass}
								disabled={view.busy !== null}
								onclick={onAnother}
							>
								{m.imports.another}
							</button>
							{#if run.failed > 0}
								<button
									type="button"
									class={primaryButtonClass}
									disabled={view.busy !== null}
									onclick={onRetry}
								>
									{view.busy ? m.imports.starting : m.imports.retry}
								</button>
							{/if}
						{:else}
							{#if view.run && !view.summary}
								<button
									type="button"
									class={quietButtonClass}
									onclick={onShowReport}
								>
									{m.imports.lastReport}
								</button>
							{/if}
							<button
								type="button"
								class={view.summary ? quietButtonClass : primaryButtonClass}
								disabled={view.busy !== null}
								onclick={() => document.getElementById(pickerId)?.click()}
							>
								<FileArrowUpIcon size={18} aria-hidden="true" />
								{#if view.busy === 'reading'}
									{m.imports.reading}
								{:else}
									{view.summary
										? m.imports.chooseAnother
										: m.imports.chooseFile}
								{/if}
							</button>
							{#if view.summary}
								<button
									type="button"
									class={primaryButtonClass}
									disabled={view.busy !== null}
									onclick={onConfirm}
								>
									{view.busy === 'starting'
										? m.imports.starting
										: m.imports.confirm(view.summary.feeds)}
								</button>
							{/if}
						{/if}
					</div>
				{/if}
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
<ConfirmDialog
	open={view.discarding}
	onOpenChange={(open) => {
		if (!open) onKeepEditing()
	}}
	title={m.saveBar.leaveTitle}
	description={m.imports.discard}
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
