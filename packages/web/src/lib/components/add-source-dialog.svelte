<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import { untrack } from 'svelte'
	import { Dialog, Label } from 'bits-ui'
	import { PlusIcon, XIcon } from 'phosphor-svelte'
	import type { AddSourceState } from '#lib/reader/state.ts'
	import ConfirmDialog from '#lib/components/confirm-dialog.svelte'
	import FeedChoices from '#lib/components/feed-choices.svelte'
	import EmptyState from '#lib/components/empty-state.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import PostThumbnail from '#lib/components/post-thumbnail.svelte'
	import {
		fieldClass,
		primaryButtonClass,
		quietButtonClass,
		dialogBodyClass,
		dialogPanelClass,
	} from '#lib/reader/styles.ts'
	import { formatWhen, kindLabel, sourceTitle } from '#lib/reader/text.ts'

	let {
		state,
		onOpenChange,
		onLinkInput,
		onLinkPaste,
		onPreview,
		onChooseFeed,
		onAdd,
		onKeepEditing,
		onDiscard,
	}: {
		state: AddSourceState
		/** Opening, or a close request: Escape, the overlay or × (the owner asks before dropping a typed link). */
		onOpenChange: (open: boolean) => void
		onKeepEditing: () => void
		onDiscard: () => void
		onLinkInput: (link: string) => void
		onLinkPaste: (text: string) => void
		onPreview: () => void
		/** Picks one of the feeds a pasted page offers. */
		onChooseFeed: (link: string) => void
		onAdd: () => void
	} = $props()
	let busy = $derived(state.action !== null)
	/** A check nobody asked for fails quietly: no alert, no error colour. */
	let failed = $derived(state.message.length > 0 && !state.automatic)
</script>

{#if state.open}
	<!-- Bound, so a close request the owner turns down never starts closing. -->
	<Dialog.Root bind:open={() => state.open, onOpenChange}>
		<Dialog.Portal>
			<Dialog.Overlay
				class="modal-backdrop fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm"
			/>
			<Dialog.Content
				id="add-source-dialog"
				tabindex={-1}
				onOpenAutoFocus={(event) => {
					event.preventDefault()
					// A suggested Source needs no typing: the dialog takes focus, not the
					// field, which would open a phone's keyboard over the Source.
					if (state.suggested)
						document.getElementById('add-source-dialog')?.focus()
				}}
				class="{dialogPanelClass} w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto max-sm:top-3 max-sm:translate-y-0"
			>
				<div class="{dialogBodyClass} p-5 sm:p-8">
					<div class="flex items-start justify-between gap-4">
						<div>
							<Dialog.Title
								level={2}
								class="text-2xl font-bold leading-tight text-ink"
							>
								{m.addASubscription}
							</Dialog.Title>
							<Dialog.Description
								class="mt-2 max-w-[36ch] text-base leading-relaxed text-muted"
							>
								{m.subscriptionLinkHelp}
							</Dialog.Description>
						</div>
						<Dialog.Close
							class="grid size-11 shrink-0 place-items-center rounded-full text-muted transition-[background-color,color,transform] duration-(--duration-control) ease-control hover:bg-hover hover:text-ink active:scale-[0.96]"
							aria-label={m.close}
						>
							<XIcon size={20} weight="regular" aria-hidden="true" />
						</Dialog.Close>
					</div>

					<form
						class="mt-6 grid gap-2"
						aria-busy={busy}
						novalidate
						onsubmit={(event) => {
							event.preventDefault()
							// Enter leads to Subscribe; only choosing it subscribes.
							if (state.preview)
								document.getElementById('subscribe-source')?.focus()
							else onPreview()
						}}
					>
						<Label.Root class="text-base font-bold text-ink" for="source-link">
							{m.linkToSubscribe}
						</Label.Root>
						<input
							id="source-link"
							{@attach (element) => {
								if (!untrack(() => state.suggested)) element.focus()
							}}
							class={fieldClass}
							value={state.link}
							oninput={(event) => {
								const field = event.currentTarget
								if (
									!(event instanceof InputEvent) ||
									event.inputType !== 'insertFromPaste'
								)
									return onLinkInput(field.value)
								onLinkPaste(field.value)
								// The same link pasted again with a stray dot changes no state.
								if (field.value !== state.link) field.value = state.link
							}}
							type="url"
							required
							placeholder={m.https}
							autocomplete="url"
							aria-describedby={state.message && !state.preview
								? 'source-link-note'
								: undefined}
							aria-invalid={failed && !state.preview}
							readonly={state.action === 'add'}
						/>
						<!-- Always there, so screen readers read what changes in it. -->
						<div aria-live="polite" data-link-status>
							{#if state.message && !state.preview}
								<p
									id="source-link-note"
									class={failed
										? 'text-base text-accent'
										: 'text-sm text-muted'}
									role={failed ? 'alert' : 'status'}
								>
									{state.message}
								</p>
							{/if}
							{#if state.preview}
								<span class="sr-only">
									{m.foundSource(
										sourceTitle(state.preview.feedTitle, state.preview.rssLink),
									)}
								</span>
							{/if}
						</div>
						{#if !state.preview && !state.choices}
							<button
								class="{primaryButtonClass} mt-3 w-full sm:w-auto sm:justify-self-start"
								type="submit"
								disabled={busy && !state.automatic}
							>
								{busy ? m.checkingLink : m.continue}
							</button>
						{/if}
					</form>
					{#if state.choices}
						<FeedChoices
							choices={state.choices}
							chosen={state.chosen}
							disabled={state.action === 'add'}
							onChoose={onChooseFeed}
						/>
						{#if state.action === 'preview'}
							<p class="mt-3 text-sm text-muted" role="status">
								{m.checkingLink}
							</p>
						{/if}
					{/if}
					{#if state.preview}
						<section class="mt-6" data-source-preview>
							<div
								class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
							>
								<h3
									tabindex="-1"
									class="flex min-w-0 items-center gap-2 text-lg font-bold text-ink outline-none"
									{@attach (element) => {
										// Someone still in the field keeps their place there.
										if (document.activeElement?.id !== 'source-link')
											element.focus()
									}}
								>
									<span class="text-muted">
										<KindIcon kind={state.preview.kind} />
									</span>
									<span class="sr-only">{kindLabel(state.preview.kind)}</span>
									<span class="min-w-0 truncate">
										{sourceTitle(
											state.preview.feedTitle,
											state.preview.rssLink,
										)}
									</span>
								</h3>
								<button
									id="subscribe-source"
									type="button"
									class="{primaryButtonClass} w-full shrink-0 sm:w-auto"
									disabled={busy}
									onclick={onAdd}
								>
									{state.action === 'add'
										? m.subscribing
										: m.subscribe}<ButtonIcon>
										<PlusIcon size={17} aria-hidden="true" />
									</ButtonIcon>
								</button>
							</div>
							{#if state.message}
								<p class="mt-3 text-base text-accent" role="alert">
									{state.message}
								</p>
							{/if}
							{#if state.preview.posts.length === 0}
								<EmptyState
									title={m.noPostsYet}
									description={m.subscriptionPreviewEmptyDescription}
								/>
							{:else}
								<ul class="mt-5 grid gap-3">
									{#each state.preview.posts.slice(0, 3) as post (post.postId)}
										<li class="flex min-w-0 items-center gap-3">
											<PostThumbnail
												imageUrl={post.imageUrl}
												link={post.link}
												content={post.contentSnippet}
												kind={state.preview.kind}
											/>
											<div class="min-w-0">
												<p class="truncate text-base font-semibold text-ink">
													{post.title}
												</p>
												{#if post.pubDate}
													<p class="mt-0.5 text-sm text-muted">
														{formatWhen(post.pubDate)}
													</p>
												{/if}
											</div>
										</li>
									{/each}
								</ul>
							{/if}
						</section>
						<p class="mt-5 text-sm leading-relaxed text-muted">
							{m.subscriptionReadHistory}
						</p>
					{/if}
				</div>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
	<ConfirmDialog
		open={state.discarding}
		onOpenChange={(open) => {
			if (!open) onKeepEditing()
		}}
		title={m.saveBar.leaveTitle}
		description={m.discardLinkDescription}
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
{/if}
