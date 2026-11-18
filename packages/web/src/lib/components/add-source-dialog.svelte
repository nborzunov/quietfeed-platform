<script lang="ts">
	import { Dialog, Label } from 'bits-ui'
	import { PlusIcon, XIcon } from 'phosphor-svelte'
	import {
		errorMessage,
		previewFeed,
		subscribeToSource,
		type PreviewFeed,
		type SourceKind
	} from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import PostThumbnail from '#lib/components/post-thumbnail.svelte'
	import { fieldClass, primaryButtonClass, quietButtonClass } from '#lib/reader/styles.ts'
	import { formatWhen, kindLabel, sourceTitle } from '#lib/reader/text.ts'

	let {
		open = $bindable(false),
		userId,
		onSubscribed
	}: {
		open: boolean
		userId: string
		onSubscribed: (rssLink: string, kind: SourceKind | undefined) => Promise<void>
	} = $props()

	let rawRssLink = $state('')
	let preview = $state<PreviewFeed | null>(null)
	let busy = $state(false)
	let action = $state<'preview' | 'add' | null>(null)
	let message = $state('')

	function setOpen(next: boolean) {
		open = next
		if (next) return
		rawRssLink = ''
		preview = null
		message = ''
		busy = false
		action = null
	}

	function onLinkInput() {
		preview = null
		message = ''
	}

	async function onPreview() {
		const link = rawRssLink.trim()
		if (link.length === 0 || busy) return

		busy = true
		action = 'preview'
		message = ''
		preview = null
		try {
			preview = await previewFeed(userId, link)
		} catch (error) {
			message = errorMessage(error)
		} finally {
			busy = false
			action = null
		}
	}

	async function onAdd(event: SubmitEvent) {
		event.preventDefault()
		const link = rawRssLink.trim()
		if (link.length === 0 || busy) return

		busy = true
		action = 'add'
		message = ''
		try {
			const current = preview ?? (await previewFeed(userId, link))
			preview = current
			const subscribed = await subscribeToSource(userId, current.rssLink)
			await onSubscribed(subscribed.rssLink, current.kind)
			setOpen(false)
		} catch (error) {
			message = errorMessage(error)
		} finally {
			busy = false
			action = null
		}
	}
</script>

{#if open}
	<Dialog.Root open onOpenChange={setOpen}>
		<Dialog.Portal>
			<Dialog.Overlay class="modal-backdrop fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm" />
			<Dialog.Content
				class="modal-panel fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-1.5rem)] w-[min(34rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[2rem] border border-line/70 bg-canvas p-1.5 shadow-[0_28px_72px_-34px_rgba(24,24,27,0.42)] outline-none"
			>
				<div class="rounded-[calc(2rem-0.375rem)] bg-reader p-5 sm:p-8">
					<div class="flex items-start justify-between gap-4">
						<div>
							<p class="mb-3 inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-accent">
								New subscription
							</p>
							<Dialog.Title level={2} class="text-2xl font-bold leading-tight text-ink">Add a subscription</Dialog.Title>
							<Dialog.Description class="mt-2 max-w-[36ch] text-base leading-relaxed text-muted">
								Paste a YouTube channel, Spotify show or RSS link. We’ll check it as we add it.
							</Dialog.Description>
						</div>
						<Dialog.Close
							class="grid size-11 shrink-0 place-items-center rounded-full text-muted transition-[background-color,color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-hover hover:text-ink active:scale-[0.96]"
							aria-label="Close"
						>
							<XIcon size={20} weight="regular" aria-hidden="true" />
						</Dialog.Close>
					</div>

					<form class="mt-7 grid gap-2" aria-busy={busy} onsubmit={onAdd}>
						<Label.Root class="text-base font-bold text-ink" for="source-link">Link to subscribe</Label.Root>
						<input
							id="source-link"
							class={fieldClass}
							bind:value={rawRssLink}
							oninput={onLinkInput}
							type="url"
							required
							placeholder="https://…"
							autocomplete="url"
							aria-describedby={message.length > 0 ? 'source-link-help source-link-error' : 'source-link-help'}
							aria-invalid={message.length > 0}
							disabled={busy}
						/>
						<p id="source-link-help" class="text-sm text-muted">
							Adding directly checks the link first. Preview details whenever you want.
						</p>
						{#if message}
							<p id="source-link-error" class="text-base text-accent" role="alert">{message}</p>
						{/if}
						<div class="mt-3 flex flex-wrap items-center gap-2.5">
							<button class={primaryButtonClass} type="submit" disabled={busy}>
								<span>{action === 'add' ? 'Subscribing…' : 'Subscribe'}</span>
								<span class="grid size-7 place-items-center rounded-full bg-canvas/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5">
									<PlusIcon size={17} weight="regular" aria-hidden="true" />
								</span>
							</button>
							<button
								class={quietButtonClass}
								type="button"
								disabled={busy || rawRssLink.trim().length === 0}
								onclick={() => void onPreview()}
							>
								{action === 'preview' ? 'Previewing…' : 'Preview details'}
							</button>
						</div>
					</form>

					{#if preview}
						<section class="mt-7 border-t border-line/70 pt-5" aria-live="polite">
							<h3 class="flex items-center gap-2 text-lg font-bold text-ink">
								<span class="text-muted"><KindIcon kind={preview.kind} /></span>
								<span class="sr-only">{kindLabel(preview.kind)}</span>
								<span class="min-w-0 truncate">{sourceTitle(preview.feedTitle, preview.rssLink)}</span>
							</h3>
							{#if preview.posts.length === 0}
								<p class="mt-3 text-base text-muted">No posts found for this subscription yet.</p>
							{:else}
								<ul class="mt-3 grid gap-3">
									{#each preview.posts.slice(0, 3) as post (post.postId)}
										<li class="flex min-w-0 items-center gap-3">
											<PostThumbnail imageUrl={post.imageUrl} link={post.link} content={post.contentSnippet} kind={preview.kind} />
											<div class="min-w-0">
												<p class="truncate text-base font-semibold text-ink">{post.title}</p>
												{#if post.pubDate}
													<p class="mt-0.5 text-sm text-muted">{formatWhen(post.pubDate)}</p>
												{/if}
											</div>
										</li>
									{/each}
								</ul>
							{/if}
						</section>
					{/if}
				</div>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
{/if}
