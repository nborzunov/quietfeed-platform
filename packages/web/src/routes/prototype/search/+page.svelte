<script lang="ts">
	/**
	 * PROTOTYPE (#30), throwaway: never merge. Three layouts of global search
	 * (`?variant=A|B|C`) around an imitation of the reader with sample Posts.
	 * A: a Search page. B: an overlay. C: an overlay that leads to the page.
	 */
	import {
		BooksIcon,
		CaretLeftIcon,
		CaretRightIcon,
		ClockIcon,
		HeartIcon,
		MagnifyingGlassIcon,
		MoonIcon,
		PlusIcon,
	} from 'phosphor-svelte'
	import { goto } from '$app/navigation'
	import { tick } from 'svelte'
	import { page } from '$app/state'
	import EmptyState from '#lib/components/empty-state.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import PostRow from '#lib/components/post-row.svelte'
	import ArticlePane from './article-pane.svelte'
	import FilterField from './filter-field.svelte'
	import SearchOverlay from './search-overlay.svelte'
	import SearchPage from './search-page.svelte'
	import { posts, search, sourceNames, type Sort } from './data.ts'

	const variants = { A: 'Search page', B: 'Overlay', C: 'Overlay + page' }
	type Variant = keyof typeof variants
	const order: Variant[] = ['A', 'B', 'C']
	let params = $derived(page.url.searchParams)
	let variant = $derived(
		order.find((key) => key === params.get('variant')) ?? 'A',
	)
	let demo = $derived(params.get('state') ?? 'normal')
	let look = $derived<'box' | 'line'>(
		params.get('filter') === 'line' ? 'line' : 'box',
	)
	let onSearchPage = $derived(params.get('view') === 'search')
	let open = $derived(
		posts.find((post) => post.postId === params.get('post')) ?? null,
	)
	const modKey = /Mac|iPhone|iPad/.test(navigator.platform)
		? 'meta+k'
		: 'ctrl+k'

	function go(patch: Record<string, string | null>, replace = false) {
		const next = new URLSearchParams(params.toString())
		for (const [key, value] of Object.entries(patch))
			if (value === null) next.delete(key)
			else next.set(key, value)
		return goto(`?${next}`, {
			replaceState: replace,
			reset: false,
		})
	}

	// Global search
	let q = $state('')
	let kind = $state('all')
	let source = $state('')
	let sort = $state<Sort>('best')
	let overlayOpen = $state(false)
	let outcome = $derived(search(q, { kind, source, sort }))
	/** The overlay has no filters. */
	let overlayOutcome = $derived(
		search(q, { kind: 'all', source: '', sort: 'best' }),
	)
	/** Imitates the wait for a pause in typing and the request. */
	let settled = $state('')
	$effect(() => {
		const next = q
		const timer = setTimeout(() => (settled = next), 350)
		return () => clearTimeout(timer)
	})
	let loading = $derived(demo === 'loading' || (!settled && !!q.trim()))
	let down = $derived(demo === 'down')

	function openGlobal(text?: string) {
		if (text !== undefined) q = text
		// The page's own field answers there; phones skip the overlay.
		if (
			variant === 'A' ||
			(variant === 'C' &&
				(onSearchPage || !matchMedia('(min-width: 768px)').matches))
		) {
			if (onSearchPage && !open)
				document
					.querySelector<HTMLInputElement>('[data-global-search]')
					?.focus()
			else go({ view: 'search', post: null })
		} else overlayOpen = true
	}
	let handingOver = $state(false)
	/** C: the overlay's field glides into the page's; a chosen Post opens beside the results. */
	async function toPage(post: string | null) {
		handingOver = true
		kind = 'all'
		source = ''
		sort = 'best'
		await tick()
		const move = async () => {
			overlayOpen = false
			await go({ view: 'search', post })
			await tick()
		}
		if (
			document.startViewTransition &&
			!matchMedia('(prefers-reduced-motion: reduce)').matches
		)
			await document.startViewTransition(move).finished
		else await move()
		if (!post)
			document.querySelector<HTMLInputElement>('[data-global-search]')?.focus()
		handingOver = false
	}

	// Local filters
	let subscriptionFilter = $state('')
	let titleFilter = $state('')
	const contains = (text: string, part: string) =>
		text.toLocaleLowerCase().includes(part.trim().toLocaleLowerCase())
	let listed = $derived(
		posts
			.filter((post) => !post.read && contains(post.title, titleFilter))
			.sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate)),
	)
	let listedSources = $derived(
		sourceNames.filter((name) => contains(name, subscriptionFilter)),
	)
	const kindOf = (name: string) =>
		posts.find((post) => post.sourceTitle === name)?.kind

	function cycle(step: number) {
		overlayOpen = false
		const at = order.indexOf(variant)
		go(
			{
				variant: order[(at + step + order.length) % order.length],
				view: null,
				post: null,
			},
			true,
		)
	}
	function keys(event: KeyboardEvent) {
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault()
			openGlobal()
			return
		}
		const target = event.target as HTMLElement
		if (overlayOpen || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return
		if (event.key === 'ArrowLeft') cycle(-1)
		else if (event.key === 'ArrowRight') cycle(1)
		else if (event.key === '/') {
			event.preventDefault()
			const fields = document.querySelectorAll<HTMLInputElement>(
				'main [data-local-filter]',
			)
			;[...fields].findLast((field) => field.offsetParent)?.focus()
		}
	}
	const navItem =
		'relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-muted hover:text-ink aria-[current=page]:text-accent md:size-11 md:min-h-0 md:flex-none md:p-0 md:hover:bg-hover md:aria-[current=page]:bg-accent-soft'
	const navLabel = 'text-xs font-semibold leading-none md:sr-only'
	const barButton =
		'min-h-9 rounded-lg px-2 text-xs font-bold text-canvas hover:bg-canvas/14'
</script>

<svelte:head><title>Prototype: search ({variant})</title></svelte:head>
<svelte:window onkeydown={keys} />

{#snippet searchAll(text: string, quiet: boolean)}
	<button
		type="button"
		onclick={() => openGlobal(text.trim())}
		data-search-all
		class={[
			'flex min-h-12 items-center gap-3 rounded-2xl text-left text-sm font-bold text-accent hover:bg-hover',
			quiet
				? 'w-full px-6 py-3'
				: 'border border-line/80 bg-reader px-5 py-2.5',
		]}
	>
		<MagnifyingGlassIcon size={18} class="shrink-0" aria-hidden="true" />
		<span class="min-w-0 truncate">Search all posts for “{text.trim()}”</span>
	</button>
{/snippet}

<div class="app-shell mobile-app-shell">
	<nav
		class="mobile-nav order-2 flex h-full w-full items-center border-t border-line/80 bg-reader px-2 pb-1 md:order-1 md:w-[4.25rem] md:flex-col md:border-t-0 md:border-r md:py-4"
		aria-label="Main"
	>
		<div
			class="flex w-full flex-1 items-center justify-around md:w-auto md:flex-none md:flex-col md:gap-2"
		>
			<button
				type="button"
				class={navItem}
				aria-current={onSearchPage ? undefined : 'page'}
				onclick={() => go({ view: null, post: null })}
			>
				<BooksIcon
					size={24}
					weight={onSearchPage ? 'regular' : 'fill'}
					aria-hidden="true"
				/><span class={navLabel}>Subscriptions</span>
			</button>
			<button
				type="button"
				class={navItem}
				aria-current={onSearchPage ? 'page' : undefined}
				onclick={() => openGlobal()}
				data-search-nav
			>
				<MagnifyingGlassIcon
					size={24}
					weight={onSearchPage ? 'bold' : 'regular'}
					aria-hidden="true"
				/><span class={navLabel}>Search</span>
			</button>
			<button type="button" class={navItem}>
				<HeartIcon size={24} aria-hidden="true" /><span class={navLabel}>
					Favorites
				</span>
			</button>
			<button type="button" class={navItem}>
				<ClockIcon size={24} aria-hidden="true" /><span class={navLabel}>
					Later
				</span>
			</button>
			<button type="button" class="{navItem} max-md:hidden">
				<PlusIcon size={22} aria-hidden="true" /><span class="sr-only">
					Add a subscription
				</span>
			</button>
			<button type="button" class="{navItem} md:hidden">
				<span
					class="grid size-6 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent"
				>
					N
				</span><span class={navLabel}>More</span>
			</button>
		</div>
	</nav>

	<main
		id="reader"
		tabindex="-1"
		class="order-1 h-full min-h-0 outline-none md:order-2"
	>
		{#if onSearchPage && variant !== 'B'}
			<SearchPage
				bind:q
				bind:kind
				bind:source
				bind:sort
				{outcome}
				{loading}
				{down}
				{modKey}
				post={open}
				fieldLeads={handingOver}
				onOpen={(post) => go({ post }, !!open)}
				onBack={() => go({ post: null })}
				onRetry={() => go({ state: null }, true)}
			/>
		{:else}
			<div
				class="grid h-full min-h-0 grid-rows-[minmax(0,1fr)] md:grid-cols-[19rem_minmax(0,1fr)] wide:grid-cols-[21rem_26rem_minmax(0,1fr)]"
			>
				<aside
					class="hidden min-h-0 flex-col border-r border-line bg-canvas md:flex"
					aria-label="Subscriptions"
				>
					<div class="shrink-0 px-4 pt-5 pb-3">
						<h2 class="mb-3 text-xl font-bold text-ink">Subscriptions</h2>
						<FilterField
							bind:value={subscriptionFilter}
							label="Filter subscriptions"
							{look}
						/>
					</div>
					<ul class="min-h-0 flex-1 overflow-y-auto px-2 pb-20">
						{#each listedSources as name (name)}
							<li
								class="flex min-h-13 items-center gap-3 rounded-2xl px-3 text-base font-semibold text-ink hover:bg-hover"
							>
								<KindIcon kind={kindOf(name)} size={18} />
								<span class="truncate">{name}</span>
							</li>
						{:else}
							<li class="px-3 py-4 text-sm text-muted">
								No Subscription matches.
							</li>
						{/each}
						{#if subscriptionFilter.trim()}<li>
								{@render searchAll(subscriptionFilter, true)}
							</li>{/if}
					</ul>
				</aside>
				<section
					class={[
						'min-h-0 flex-col border-line bg-reader wide:flex wide:border-r',
						open ? 'hidden' : 'flex',
					]}
					aria-label="New posts"
				>
					<div class="shrink-0 px-4 pt-5 pb-3 md:px-6">
						<h1 class="mb-3 text-xl font-bold text-ink">New posts</h1>
						<FilterField
							bind:value={titleFilter}
							label="Filter by title"
							{look}
							hint
						/>
					</div>
					<div class="relative min-h-0 flex-1 overflow-y-auto px-2 pb-24">
						{#if listed.length === 0}
							<EmptyState
								illustration="search"
								title="No titles match in New posts"
								description="It may be in a Post you’ve read, or in the text."
							>
								{@render searchAll(titleFilter, false)}
							</EmptyState>
						{:else}
							<ul class="grid gap-0.5">
								{#each listed as item, index (item.postId)}
									{@const next = new URLSearchParams(params.toString())}
									{@const _ = next.set('post', item.postId)}
									<PostRow
										{item}
										{index}
										href="?{next}"
										selected={open?.postId === item.postId}
										sourceName={item.sourceTitle}
										sourceKind={item.kind}
										showSource
										artwork={false}
										busy={false}
										onToggle={() => {}}
										onCollection={() => {}}
									/>
								{/each}
							</ul>
							{#if titleFilter.trim()}{@render searchAll(
									titleFilter,
									true,
								)}{/if}
						{/if}
					</div>
				</section>
				<section
					class={['min-h-0 bg-reader wide:block', open ? 'block' : 'hidden']}
					aria-label="Post"
				>
					{#if open}<ArticlePane
							post={open}
							backLabel="Back to New posts"
							onBack={() => go({ post: null })}
						/>{:else}<p
							class="grid h-full place-items-center text-base text-muted"
						>
							Open a Post to read it here.
						</p>{/if}
				</section>
			</div>
		{/if}
	</main>
</div>

<SearchOverlay
	bind:open={overlayOpen}
	bind:q
	outcome={overlayOutcome}
	{loading}
	{down}
	leadsToPage={variant === 'C'}
	{handingOver}
	onOpen={(post) => {
		if (variant === 'C') return void toPage(post)
		overlayOpen = false
		go({ post })
	}}
	onSeeAll={() => void toPage(null)}
	onRetry={() => go({ state: null }, true)}
/>

<!-- Prototype controls, not part of the design. -->
<div
	class="fixed bottom-20 left-1/2 z-40 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-1 rounded-2xl bg-ink px-1.5 py-1 text-canvas shadow-2xl md:bottom-3"
	role="toolbar"
	aria-label="Prototype controls"
>
	<button
		type="button"
		class={barButton}
		aria-label="Previous layout"
		onclick={() => cycle(-1)}
	>
		<CaretLeftIcon size={16} aria-hidden="true" />
	</button>
	<span class="text-center text-xs font-bold whitespace-nowrap md:min-w-32">
		{variant}<span class="max-md:hidden">: {variants[variant]}</span>
	</span>
	<button
		type="button"
		class={barButton}
		aria-label="Next layout"
		onclick={() => cycle(1)}
	>
		<CaretRightIcon size={16} aria-hidden="true" />
	</button>
	<button
		type="button"
		class={barButton}
		onclick={() => go({ filter: look === 'box' ? 'line' : null }, true)}
	>
		Filter: {look}
	</button>
	<button
		type="button"
		class={barButton}
		onclick={() =>
			go(
				{
					state:
						demo === 'normal' ? 'loading' : demo === 'loading' ? 'down' : null,
				},
				true,
			)}
	>
		State: {demo}
	</button>
	<button
		type="button"
		class={barButton}
		aria-label="Switch theme"
		onclick={() => document.documentElement.classList.toggle('dark')}
	>
		<MoonIcon size={16} aria-hidden="true" />
	</button>
</div>

<style>
	:global(::view-transition-group(*)) {
		animation-duration: 320ms;
		animation-timing-function: var(--ease-control);
	}
	:global(::view-transition-old(root)),
	:global(::view-transition-new(root)) {
		animation-duration: 220ms;
	}
</style>
