<script lang="ts">
	// PROTOTYPE (#30), throwaway. The full page of variants A and C.
	import { MagnifyingGlassIcon, XIcon } from 'phosphor-svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import { segmentTabClass } from '#lib/reader/styles.ts'
	import ArticlePane from './article-pane.svelte'
	import Results from './results.svelte'
	import {
		sourceNames,
		type ProtoPost,
		type SearchOutcome,
		type Sort,
	} from './data.ts'
	let {
		q = $bindable(''),
		kind = $bindable('all'),
		source = $bindable(''),
		sort = $bindable('best'),
		outcome,
		loading,
		down,
		modKey,
		post,
		onOpen,
		onBack,
		onRetry,
		fieldLeads = false,
	}: {
		q: string
		kind: string
		source: string
		sort: Sort
		outcome: SearchOutcome
		loading: boolean
		down: boolean
		modKey: string
		post: ProtoPost | null
		onOpen: (postId: string) => void
		onBack: () => void
		onRetry: () => void
		/** The overlay's field is moving into this one. */
		fieldLeads?: boolean
	} = $props()
	const kinds = [
		['all', 'All'],
		['posts', 'Posts'],
		['video', 'Video'],
		['podcast', 'Podcast'],
	]
	const selectClass =
		'h-10 min-w-0 rounded-xl border-line/70 bg-reader py-0 pr-8 pl-3 text-sm font-semibold text-ink focus:border-accent focus:ring-2 focus:ring-accent/15'
	let filtered = $derived(kind !== 'all' || !!source)
	let ready = $derived(!!q.trim() && !loading && !down)
</script>

<div
	class="grid h-full min-h-0 grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(24rem,34rem)_minmax(0,1fr)]"
>
	<section
		class={[
			'min-h-0 flex-col border-line bg-reader lg:flex lg:border-r',
			post ? 'hidden' : 'flex',
		]}
		aria-label="Search all posts"
	>
		<div class="shrink-0 border-b border-line/70 px-4 pt-5 pb-3 md:px-6">
			<h1 class="mb-3 text-xl font-bold text-ink">Search</h1>
			<label
				class="relative block"
				style:view-transition-name={fieldLeads ? 'global-search' : 'none'}
			>
				<span class="sr-only">Search all posts</span>
				<MagnifyingGlassIcon
					class="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-accent"
					size={22}
					weight="bold"
					aria-hidden="true"
				/>
				<!-- svelte-ignore a11y_autofocus -->
				<input
					bind:value={q}
					type="text"
					autofocus={!post}
					data-global-search
					placeholder="Search all posts"
					class="h-13 w-full rounded-2xl border border-line bg-canvas pr-20 pl-12 text-lg text-ink shadow-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/25"
				/>
				{#if q}<button
						type="button"
						class="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-xl text-muted hover:bg-hover hover:text-ink"
						aria-label="Clear search"
						onclick={() => (q = '')}
					>
						<XIcon size={17} aria-hidden="true" />
					</button>{:else}<span
						class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2"
					>
						<KeyHint binding={modKey} variant="surface" />
					</span>{/if}
			</label>
			<div
				class="mt-3 flex rounded-xl bg-sunken/70 p-1"
				role="group"
				aria-label="Kind"
			>
				{#each kinds as [value, label] (value)}<button
						type="button"
						aria-pressed={kind === value}
						data-state={kind === value ? 'active' : 'inactive'}
						class="{segmentTabClass} min-h-9 flex-1 rounded-lg text-sm font-semibold"
						onclick={() => (kind = value)}
					>
						{label}
					</button>{/each}
			</div>
			<div class="mt-2 flex items-center gap-2">
				<select
					class="{selectClass} flex-1"
					bind:value={source}
					aria-label="Source"
				>
					<option value="">All Sources</option>
					{#each sourceNames as name (name)}<option value={name}>
							{name}
						</option>{/each}
				</select>
				<select class={selectClass} bind:value={sort} aria-label="Sort">
					<option value="best">Best match</option>
					<option value="newest">Newest</option>
					<option value="oldest">Oldest</option>
				</select>
			</div>
			<p class="mt-2 min-h-5 text-sm text-muted" role="status">
				{#if ready}{outcome.results.length}
					{outcome.results.length === 1 ? 'Post' : 'Posts'}{/if}
			</p>
		</div>
		<div class="relative min-h-0 flex-1 overflow-y-auto pb-20">
			<Results
				{q}
				{outcome}
				{loading}
				{down}
				{filtered}
				selectedId={post?.postId}
				{onOpen}
				{onRetry}
				onClearFilters={() => {
					kind = 'all'
					source = ''
				}}
			/>
		</div>
	</section>
	<section
		class={['min-h-0 bg-reader lg:block', post ? 'block' : 'hidden']}
		aria-label="Post"
	>
		{#if post}
			{#key post.postId}<div class="motion-rise h-full">
					<ArticlePane {post} backLabel="Back to results" {onBack} />
				</div>{/key}
		{:else}
			<p class="grid h-full place-items-center text-base text-muted">
				Open a result to read it here.
			</p>
		{/if}
	</section>
</div>
