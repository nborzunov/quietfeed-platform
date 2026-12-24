<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Dialog } from 'bits-ui'
	import type { Attachment } from 'svelte/attachments'
	import {
		ArrowClockwiseIcon,
		ArrowRightIcon,
		MagnifyingGlassIcon,
	} from 'phosphor-svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import LoadError from '#lib/components/load-error.svelte'
	import ResultRow from './result-row.svelte'
	import ResultSkeleton from './result-skeleton.svelte'
	import { isPlainClick } from '#lib/navigation/plain-click.ts'
	import { overlayPanelClass, quietButtonClass } from '#lib/reader/styles.ts'
	import type { SearchOverlayView } from '#lib/search/overlay.ts'
	import { searchHref } from '#lib/search/place.ts'
	import type { SearchResultsState } from '#lib/search/results.ts'

	/** Global search over any page: a field, five results and the way to the search page. */
	let {
		view,
		results,
		searchText,
		isOpenKey,
		onType,
		onMove,
		onEnter,
		onOpenPost,
		onOpenPage,
		onRetry,
		onClose,
	}: {
		view: SearchOverlayView
		results: SearchResultsState
		/** Search looks inside Posts, not only at titles. */
		searchText: boolean
		/** The key that opened the overlay, so the browser doesn't act on it here. */
		isOpenKey: (event: KeyboardEvent) => boolean
		onType: (text: string) => void
		onMove: (by: 1 | -1) => void
		onEnter: () => void
		onOpenPost: (postId: string) => void
		onOpenPage: () => void
		onRetry: () => void
		onClose: () => void
	} = $props()

	const id = $props.id()
	const listId = `${id}-results`
	const optionId = (index: number) => `${id}-result-${index}`
	let field: HTMLInputElement | undefined
	const holdField: Attachment<HTMLInputElement> = (node) => {
		field = node
	}
	let bodyHeight = $state(0)
	let words = $derived(view.typed.trim())
	let found = $derived(words ? results.results : [])

	function onkeydown(
		event: KeyboardEvent & { currentTarget: HTMLInputElement },
	) {
		if (event.isComposing) return
		if (isOpenKey(event)) event.currentTarget.select()
		else if (event.key === 'ArrowDown') onMove(1)
		else if (event.key === 'ArrowUp') onMove(-1)
		else if (event.key === 'Enter') onEnter()
		else return
		event.preventDefault()
	}
	/** Keeps the chosen row in view in a short window. */
	const reveal =
		(chosen: boolean): Attachment<HTMLElement> =>
		(node) => {
			if (chosen) node.scrollIntoView({ block: 'nearest' })
		}
</script>

{#snippet body()}
	{#if !words}
		<!-- The field alone. -->
	{:else if results.error?.down}
		<div class="grid justify-items-start gap-1 px-5 py-6" role="status">
			<p class="text-base font-bold text-ink">{m.search.downTitle}</p>
			<p class="text-sm text-muted">{m.search.downDescription}</p>
			<button type="button" class="{quietButtonClass} mt-3" onclick={onRetry}>
				<ArrowClockwiseIcon size={18} aria-hidden="true" />
				<span>{m.retry}</span>
			</button>
		</div>
	{:else if results.error}
		<LoadError class="px-5 py-6" message={results.error.message} {onRetry} />
	{:else if !results.answered}
		<ResultSkeleton rows={3} />
	{:else if found.length === 0}
		<div class="px-5 py-6" role="status">
			<p class="text-base font-bold break-words text-ink">
				{searchText
					? m.search.nothing(results.answered.q.trim())
					: m.search.nothingInTitles(results.answered.q.trim())}
			</p>
			<p class="mt-1 text-sm text-muted">
				{#if searchText}{m.search.nothingTip}{:else}{m.search.titlesOnly}
					<a
						class="font-semibold text-ink underline underline-offset-4"
						href="/settings"
						onclick={onClose}
					>
						{m.settings}
					</a>.{/if}
			</p>
		</div>
	{:else}
		{#if results.approximate}
			<p class="px-6 pt-3 text-sm text-muted" role="status">
				{m.search.approximate(results.answered.q.trim())}
			</p>
		{/if}
		<div
			class="grid gap-0.5 p-2"
			role="listbox"
			id={listId}
			aria-label={m.search.results}
		>
			{#each found as result, index (result.post.postId)}
				<!-- Focus stays in the field, which moves through the options with Up and Down. -->
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					id={optionId(index)}
					role="option"
					tabindex="-1"
					aria-selected={index === view.active}
					class={[
						'relative rounded-2xl py-2.5 pr-4 pl-6 transition-colors duration-(--duration-control) ease-control',
						index === view.active ? 'bg-accent-soft/65' : 'hover:bg-hover',
					]}
					data-post-id={result.post.postId}
					onpointerdown={(event) => event.preventDefault()}
					onclick={() => onOpenPost(result.post.postId)}
					{@attach reveal(index === view.active)}
				>
					<ResultRow {result} post={result.post} compact />
				</div>
			{/each}
		</div>
	{/if}
{/snippet}

<Dialog.Root
	open={view.open}
	onOpenChange={(open) => {
		if (!open) onClose()
	}}
>
	<Dialog.Portal>
		<Dialog.Overlay
			class={[
				'fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm',
				!view.leaving && 'modal-backdrop',
			]}
		/>
		<Dialog.Content
			class={[overlayPanelClass, !view.leaving && 'modal-panel']}
			onOpenAutoFocus={(event) => {
				event.preventDefault()
				field?.focus()
				field?.select()
			}}
			onCloseAutoFocus={(event) => {
				// The search page takes the focus.
				if (view.leaving) event.preventDefault()
			}}
			data-search-overlay
		>
			<Dialog.Title class="sr-only">{m.search.title}</Dialog.Title>
			<div
				class={[
					'search-glide relative shrink-0 border-b',
					words ? 'border-line/70' : 'border-transparent',
				]}
			>
				<MagnifyingGlassIcon
					class="pointer-events-none absolute top-1/2 left-5 -translate-y-1/2 text-accent"
					size={22}
					weight="bold"
					aria-hidden="true"
				/>
				<input
					{@attach holdField}
					type="text"
					role="combobox"
					enterkeyhint="search"
					autocomplete="off"
					class="h-16 w-full border-0 bg-transparent pr-5 pl-14 text-lg text-ink outline-none! placeholder:text-faint focus:ring-0"
					aria-label={m.search.title}
					placeholder={m.search.title}
					aria-autocomplete="list"
					aria-expanded={found.length > 0}
					aria-controls={found.length > 0 ? listId : undefined}
					aria-activedescendant={view.active >= 0
						? optionId(view.active)
						: undefined}
					value={view.typed}
					oninput={(event) => onType(event.currentTarget.value)}
					{onkeydown}
				/>
			</div>
			<div
				class="search-overlay-body min-h-0 overflow-y-auto"
				style:height="{bodyHeight}px"
			>
				<div bind:offsetHeight={bodyHeight}>{@render body()}</div>
			</div>
			{#if found.length > 0}
				<a
					class="flex min-h-13 shrink-0 items-center gap-2 border-t border-line/70 px-6 text-sm font-bold text-accent transition-colors duration-(--duration-control) ease-control hover:bg-hover"
					href={searchHref({ q: view.typed })}
					onclick={(event) => {
						if (!isPlainClick(event)) return
						event.preventDefault()
						onOpenPage()
					}}
				>
					<span class="flex-1">{m.search.seeAll(results.count)}</span>
					<!-- With a result chosen, Enter opens that one. -->
					{#if view.active < 0}<KeyHint
							binding="enter"
							variant="surface"
						/>{/if}
					<ArrowRightIcon size={16} aria-hidden="true" />
				</a>
			{/if}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
