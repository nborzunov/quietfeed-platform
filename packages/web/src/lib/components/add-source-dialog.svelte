<script lang="ts">
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import { Dialog, Label } from 'bits-ui'
	import { PlusIcon, XIcon } from 'phosphor-svelte'
	import type { AddSourceState } from '#lib/reader/state.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import PostThumbnail from '#lib/components/post-thumbnail.svelte'
	import {
		fieldClass,
		primaryButtonClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'
	import { formatWhen, kindLabel, sourceTitle } from '#lib/reader/text.ts'

	let {
		state,
		onOpenChange,
		onLinkInput,
		onPreview,
		onAdd,
		onEdit,
	}: {
		state: AddSourceState
		onOpenChange: (open: boolean) => void
		onLinkInput: (link: string) => void
		onPreview: () => void
		onEdit: () => void
		onAdd: () => void
	} = $props()
	let busy = $derived(state.action !== null)
</script>

{#if state.open}
	<Dialog.Root open={state.open} {onOpenChange}>
		<Dialog.Portal>
			<Dialog.Overlay
				class="modal-backdrop fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm"
			/>
			<Dialog.Content
				onOpenAutoFocus={(event) => event.preventDefault()}
				class="modal-panel fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-1.5rem)] w-[min(34rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[2rem] border border-line/70 bg-canvas p-1.5 shadow-[0_28px_72px_-34px_rgba(24,24,27,0.42)] outline-none"
			>
				<div class="rounded-[calc(2rem-0.375rem)] bg-reader p-5 sm:p-8">
					<div class="flex items-start justify-between gap-4">
						<div>
							<Dialog.Title
								level={2}
								class="text-2xl font-bold leading-tight text-ink"
							>
								{state.preview ? 'Review subscription' : 'Add a subscription'}
							</Dialog.Title>
							<Dialog.Description
								class="mt-2 max-w-[36ch] text-base leading-relaxed text-muted"
							>
								{state.preview
									? 'Step 2 of 2 · Check the Source, then save your subscription.'
									: 'Step 1 of 2 · Enter a YouTube channel, Spotify show or RSS link.'}
							</Dialog.Description>
						</div>
						<Dialog.Close
							class="grid size-11 shrink-0 place-items-center rounded-full text-muted transition-[background-color,color,transform] duration-(--duration-control) ease-control hover:bg-hover hover:text-ink active:scale-[0.96]"
							aria-label="Close"
						>
							<XIcon size={20} weight="regular" aria-hidden="true" />
						</Dialog.Close>
					</div>

					{#if !state.preview}
						<form
							class="mt-7 grid gap-2"
							aria-busy={busy}
							onsubmit={(event) => {
								event.preventDefault()
								onPreview()
							}}
						>
							<Label.Root
								class="text-base font-bold text-ink"
								for="source-link"
							>
								Link to subscribe
							</Label.Root>
							<input
								id="source-link"
								{@attach (element) => element.focus()}
								class={fieldClass}
								value={state.link}
								oninput={(event) => onLinkInput(event.currentTarget.value)}
								type="url"
								required
								placeholder="https://…"
								autocomplete="url"
								aria-describedby={state.message.length > 0
									? 'source-link-help source-link-error'
									: 'source-link-help'}
								aria-invalid={state.message.length > 0}
								disabled={busy}
							/>
							<p id="source-link-help" class="text-sm text-muted">
								You’ll review the Source before subscribing.
							</p>
							{#if state.message}
								<p
									id="source-link-error"
									class="text-base text-accent"
									role="alert"
								>
									{state.message}
								</p>
							{/if}
							<button
								class="{primaryButtonClass} mt-3"
								type="submit"
								disabled={busy}
							>
								{busy ? 'Checking link…' : 'Continue'}
							</button>
						</form>
					{:else}
						<section class="mt-6" aria-live="polite">
							<h3
								tabindex="-1"
								class="flex items-center gap-2 text-lg font-bold text-ink outline-none"
								{@attach (element) => element.focus()}
							>
								<span class="text-muted">
									<KindIcon kind={state.preview.kind} />
								</span>
								<span class="sr-only">{kindLabel(state.preview.kind)}</span>
								<span class="min-w-0 truncate">
									{sourceTitle(state.preview.feedTitle, state.preview.rssLink)}
								</span>
							</h3>
							{#if state.preview.posts.length === 0}
								<EmptyState
									title="No posts yet"
									description="No posts found for this subscription yet. You can still subscribe and receive new Posts."
								/>
							{:else}
								<ul class="mt-3 grid gap-3">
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
						<p class="mt-4 break-words text-sm text-muted">
							{state.preview.rssLink}
						</p>
						<p class="mt-3 text-sm leading-relaxed text-muted">
							On your first subscription, existing Posts start read; new Posts
							arrive unread. Resubscribing preserves your read history.
						</p>
						{#if state.message}<p
								class="mt-3 text-base text-accent"
								role="alert"
							>
								{state.message}
							</p>{/if}
						<form
							class="mt-5 flex items-center justify-between gap-3"
							aria-busy={busy}
							onsubmit={(event) => {
								event.preventDefault()
								onAdd()
							}}
						>
							<button
								type="button"
								class={textButtonClass}
								disabled={busy}
								onclick={onEdit}
							>
								Back to link
							</button>
							<button type="submit" class={primaryButtonClass} disabled={busy}>
								{state.action === 'add'
									? 'Subscribing…'
									: 'Subscribe'}<ButtonIcon>
									<PlusIcon size={17} aria-hidden="true" />
								</ButtonIcon>
							</button>
						</form>
					{/if}
				</div>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
{/if}
