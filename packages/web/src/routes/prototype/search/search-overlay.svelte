<script lang="ts">
	// PROTOTYPE (#30), throwaway. The overlay of variants B and C.
	import { Dialog } from 'bits-ui'
	import { ArrowRightIcon, MagnifyingGlassIcon } from 'phosphor-svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import Results from './results.svelte'
	import type { SearchOutcome } from './data.ts'
	let {
		open = $bindable(false),
		q = $bindable(''),
		outcome,
		loading,
		down,
		/** C: a few results, then Enter opens the page. B: all of them, scrolling. */
		leadsToPage,
		onOpen,
		onSeeAll,
		onRetry,
		handingOver = false,
	}: {
		open: boolean
		q: string
		outcome: SearchOutcome
		loading: boolean
		down: boolean
		leadsToPage: boolean
		onOpen: (postId: string) => void
		onSeeAll: () => void
		onRetry: () => void
		/** The page takes over: leave at once, its field continues from here. */
		handingOver?: boolean
	} = $props()
	let bodyHeight = $state(0)
	let limit = $derived(leadsToPage ? 5 : 50)
	let count = $derived(Math.min(outcome.results.length, limit))
	let active = $state(-1)
	let ready = $derived(!!q.trim() && !loading && !down)

	function keys(event: KeyboardEvent) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault()
			if (!ready || count === 0) return
			const step = event.key === 'ArrowDown' ? 1 : -1
			active = Math.max(-1, Math.min(count - 1, active + step))
			document
				.getElementById(`result-${active}`)
				?.scrollIntoView({ block: 'nearest' })
		} else if (event.key === 'Enter' && ready) {
			event.preventDefault()
			// C: Enter without a chosen row opens the page; B: the first result.
			if (active >= 0) onOpen(outcome.results[active].post.postId)
			else if (leadsToPage) onSeeAll()
			else if (count > 0) onOpen(outcome.results[0].post.postId)
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay
			class={[
				'fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm',
				!handingOver && 'modal-backdrop',
			]}
		/>
		<Dialog.Content
			onCloseAutoFocus={(event) => handingOver && event.preventDefault()}
			onOpenAutoFocus={(event) => {
				event.preventDefault()
				document
					.querySelector<HTMLInputElement>('[data-overlay-search]')
					?.select()
			}}
			class="{handingOver
				? ''
				: 'modal-panel'} fixed top-3 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(42rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col overflow-hidden rounded-3xl border border-line/70 bg-reader shadow-2xl outline-none md:top-[12vh] md:max-h-[70vh]"
		>
			<Dialog.Title class="sr-only">Search all posts</Dialog.Title>
			<label
				class={[
					'relative block shrink-0 border-b bg-reader',
					q.trim() ? 'border-line/70' : 'border-transparent',
				]}
				style:view-transition-name={open ? 'global-search' : 'none'}
			>
				<span class="sr-only">Search all posts</span>
				<MagnifyingGlassIcon
					class="pointer-events-none absolute top-1/2 left-5 -translate-y-1/2 text-accent"
					size={22}
					weight="bold"
					aria-hidden="true"
				/>
				<input
					type="text"
					bind:value={q}
					oninput={() => (active = -1)}
					onkeydown={keys}
					data-overlay-search
					placeholder="Search all posts"
					class="h-16 w-full border-0 bg-transparent outline-none! pr-5 pl-14 text-lg text-ink placeholder:text-faint focus:ring-0"
				/>
			</label>
			<div
				class="min-h-0 overflow-y-auto transition-[height] duration-(--duration-control) ease-control motion-reduce:transition-none"
				style:height="{bodyHeight}px"
			>
				<div bind:offsetHeight={bodyHeight}>
					<Results
						{q}
						{outcome}
						{loading}
						{down}
						{limit}
						compact
						activeIndex={active}
						{onOpen}
						{onRetry}
					/>
				</div>
			</div>
			{#if ready && leadsToPage && outcome.results.length > 0}
				<button
					type="button"
					class="flex min-h-13 shrink-0 items-center gap-2 border-t border-line/70 px-6 text-left text-sm font-bold text-accent hover:bg-hover"
					onclick={onSeeAll}
				>
					<span class="flex-1">
						See all {outcome.results.length} results, with filters
					</span><KeyHint binding="enter" variant="surface" /><ArrowRightIcon
						size={16}
						aria-hidden="true"
					/>
				</button>
			{/if}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
