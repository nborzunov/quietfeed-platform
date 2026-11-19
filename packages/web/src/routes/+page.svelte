<script lang="ts">
	import { afterNavigate, goto, invalidateAll } from '$app/navigation'
	import { navigating } from '$app/state'
	import {
		ArticleIcon,
		ArrowRightIcon,
		MicrophoneIcon,
		PlusIcon,
		VideoCameraIcon,
	} from 'phosphor-svelte'
	import { onDestroy } from 'svelte'
	import {
		createFilters,
		filterPosts,
		filterSources,
	} from '#lib/reader/filters.ts'
	import { createReaderState } from '#lib/reader/state.ts'
	import AddSourceDialog from '#lib/components/add-source-dialog.svelte'
	import ReaderToolbar from '#lib/components/reader-toolbar.svelte'
	import RefreshStatus from '#lib/components/refresh-status.svelte'
	import PostList from '#lib/components/post-list.svelte'
	import PostReader from '#lib/components/post-reader.svelte'
	import Rail from '#lib/components/rail.svelte'
	import SourceColumn from '#lib/components/source-column.svelte'
	import { readerHref } from '#lib/reader/href.ts'
	import { primaryButtonClass } from '#lib/reader/styles.ts'
	import { sourceHost, sourceTitle } from '#lib/reader/text.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
	const reader = createReaderState(() => data, {
		navigate: goto,
		reload: invalidateAll,
	})
	const filters = createFilters()
	const sourceFilters = createFilters()
	afterNavigate(({ to }) => {
		if (data.account) {
			filters.open(data.account.id, data.source)
			sourceFilters.open(data.account.id, 'sources')
			if (
				data.kind !== $sourceFilters.kind &&
				!to?.url.searchParams.has('kind')
			)
				void reader.selectKind($sourceFilters.kind)
		}
		void reader.loadArtwork(data.source, selectedFeed?.kind, data.items)
	})
	let visibleItems = $derived(filterPosts(data.items, $filters, data.source))
	let visibleFeeds = $derived(filterSources(data.feeds, $sourceFilters))
	onDestroy(reader.dispose)

	let selectedFeed = $derived(
		data.feeds.find((feed) => feed.rssLink === data.source) ?? null,
	)
	let selectedPost = $derived(
		data.items.find((item) => item.postId === data.post) ?? null,
	)
	let openTitle = $derived(
		data.source === 'favorite'
			? 'Favorites'
			: data.source === 'later'
				? 'Later'
				: selectedFeed
					? sourceTitle(selectedFeed.feedTitle, selectedFeed.rssLink)
					: sourceHost(data.source),
	)
	let documentTitle = $derived.by(() => {
		const postTitle = selectedPost?.title?.trim()
		if (postTitle) return postTitle
		if (data.source) return openTitle
		return 'Subscriptions'
	})
	let openingSource = $derived.by(() => {
		const next = navigating.to
		if (!next || next.url.pathname !== '/') return false
		const nextSource = next.url.searchParams.get('source') ?? ''
		return nextSource !== data.source
	})
</script>

<svelte:head>
	<title>{documentTitle}</title>
</svelte:head>

{#if !data.account}
	<main
		id="reader"
		tabindex="-1"
		class="grid min-h-[100dvh] outline-none md:grid-cols-[minmax(0,1.15fr)_minmax(16rem,0.85fr)]"
	>
		<section
			class="flex flex-col justify-between px-5 py-7 sm:px-8 md:px-14 md:py-12"
		>
			<a
				href="/"
				class="inline-flex min-h-11 w-fit items-center rounded-full px-3 text-base font-bold text-ink transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-hover"
			>
				Media crawler
			</a>
			<div class="max-w-xl py-14 md:py-24">
				<p
					class="inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-accent"
				>
					Your reading space
				</p>
				<h1
					class="mt-5 text-4xl font-bold leading-[1.08] tracking-tight text-ink sm:text-5xl md:text-6xl"
				>
					Everything you follow, in one reader.
				</h1>
				<p class="mt-5 max-w-[42ch] text-lg leading-relaxed text-muted">
					Keep posts, videos and podcasts together. Pick a subscription, open
					its newest post and get back to what matters.
				</p>
				<a href="/sign-in" class="{primaryButtonClass} mt-8">
					<span>Sign in</span>
					<span
						class="grid size-7 place-items-center rounded-full bg-canvas/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5"
					>
						<ArrowRightIcon size={17} weight="regular" aria-hidden="true" />
					</span>
				</a>
			</div>
			<p class="text-sm font-medium text-muted">
				A quiet home for the things you want to read and hear.
			</p>
		</section>
		<aside
			class="flex flex-col justify-center gap-3 bg-sunken px-5 py-8 sm:px-8 md:min-h-[100dvh] md:px-10 md:py-14"
			aria-label="Supported subscriptions"
		>
			<p class="mb-2 text-sm font-bold uppercase tracking-[0.14em] text-muted">
				Three ways to follow
			</p>
			<div class="grid gap-2.5">
				<div
					class="flex items-center gap-4 rounded-2xl bg-reader p-4 shadow-[0_12px_32px_-28px_rgba(24,24,27,0.35)]"
				>
					<span
						class="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"
					>
						<ArticleIcon size={22} weight="regular" aria-hidden="true" />
					</span>
					<span>
						<span class="block text-base font-bold text-ink">Posts</span><span
							class="block text-sm text-muted"
						>
							Articles and RSS feeds
						</span>
					</span>
				</div>
				<div
					class="flex items-center gap-4 rounded-2xl bg-reader p-4 shadow-[0_12px_32px_-28px_rgba(24,24,27,0.35)]"
				>
					<span
						class="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"
					>
						<VideoCameraIcon size={22} weight="regular" aria-hidden="true" />
					</span>
					<span>
						<span class="block text-base font-bold text-ink">Video</span><span
							class="block text-sm text-muted"
						>
							YouTube channels
						</span>
					</span>
				</div>
				<div
					class="flex items-center gap-4 rounded-2xl bg-reader p-4 shadow-[0_12px_32px_-28px_rgba(24,24,27,0.35)]"
				>
					<span
						class="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"
					>
						<MicrophoneIcon size={22} weight="regular" aria-hidden="true" />
					</span>
					<span>
						<span class="block text-base font-bold text-ink">Podcast</span><span
							class="block text-sm text-muted"
						>
							Spotify shows
						</span>
					</span>
				</div>
			</div>
		</aside>
	</main>
{:else}
	<div
		class="mobile-app-shell grid h-[100dvh] min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)_4.5rem] overflow-hidden md:grid-cols-[4.25rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]"
	>
		<Rail
			view={data.source}
			email={data.account.email}
			addOpen={$reader.add.open}
			signingOut={$reader.signingOut}
			onAdd={() => reader.setAddOpen(true)}
			onSignOut={reader.signOut}
		/>
		<main
			id="reader"
			tabindex="-1"
			class="order-1 flex h-full min-h-0 flex-col outline-none md:order-2"
		>
			{#if navigating.to}
				<div
					class="relative h-0.5 shrink-0 overflow-hidden bg-accent-soft"
					aria-hidden="true"
				>
					<div
						class="motion-sweep absolute inset-y-0 left-0 w-1/3 bg-accent"
					></div>
				</div>
			{/if}
			{#if $reader.message}
				<p
					class="shrink-0 bg-accent-soft px-4 py-2 text-base text-accent"
					role="status"
				>
					{$reader.message}
				</p>
			{/if}
			<div
				class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] md:grid-cols-[19rem_minmax(0,1fr)] xl:grid-cols-[21rem_minmax(0,1fr)] 2xl:grid-cols-[23rem_minmax(0,1fr)]"
			>
				<aside
					class={[
						'h-full min-h-0 overflow-hidden bg-canvas md:border-r md:border-line',
						data.source ? 'hidden md:flex md:flex-col' : 'flex flex-col',
					]}
					aria-label="Subscriptions"
				>
					<div class="min-h-0 flex-1">
						<SourceColumn
							feeds={visibleFeeds}
							totalCount={data.feeds.length}
							kind={data.kind}
							source={data.source}
							onSelectKind={(kind) => {
								sourceFilters.set({ kind })
								void reader.selectKind(kind)
							}}
							error={data.error}
							busy={$reader.busy}
							onAdd={() => reader.setAddOpen(true)}
							onUnsubscribe={reader.unsubscribe}
						>
							{#snippet toolbar()}
								<ReaderToolbar
									value={$sourceFilters}
									onChange={sourceFilters.set}
									scope="sources"
								/>
							{/snippet}
						</SourceColumn>
					</div>
				</aside>
				<section
					class={[
						'h-full min-h-0 overflow-hidden bg-reader',
						data.source || openingSource ? 'block' : 'hidden md:block',
					]}
					aria-label="Posts"
					aria-busy={openingSource}
				>
					{#if openingSource}
						<p class="sr-only" role="status">Loading posts</p>
						<div class="px-4 py-4 md:px-6" aria-hidden="true">
							{#each [0, 1, 2, 3, 4, 5] as index (index)}
								<div
									class="motion-rise grid gap-2 border-b border-line py-4"
									style:--i={index}
								>
									<div class="h-3 w-16 rounded-full bg-sunken"></div>
									<div class="h-4 w-4/5 rounded-full bg-hover"></div>
									<div class="h-3 w-2/5 rounded-full bg-sunken"></div>
								</div>
							{/each}
						</div>
					{:else if data.source.length === 0}
						<div class="grid h-full place-items-center px-5 py-8 md:px-12">
							<div class="w-full max-w-md text-center">
								<svg
									class="mx-auto mb-7 h-auto w-64 max-w-full sm:w-72"
									viewBox="0 0 320 210"
									fill="none"
									aria-hidden="true"
								>
									<ellipse
										cx="160"
										cy="181"
										rx="112"
										ry="13"
										fill="var(--color-sunken)"
									/>
									<circle
										cx="158"
										cy="104"
										r="84"
										fill="var(--color-accent-soft)"
										opacity=".45"
									/>
									<rect
										x="74"
										y="34"
										width="172"
										height="136"
										rx="19"
										fill="var(--color-reader)"
										stroke="var(--color-line)"
										stroke-width="1.5"
									/>
									<rect
										x="89"
										y="49"
										width="142"
										height="61"
										rx="12"
										fill="var(--color-sunken)"
									/>
									<circle
										cx="205"
										cy="67"
										r="8"
										fill="var(--color-accent)"
										opacity=".78"
									/>
									<path
										d="m89 101 35-34 27 25 20-18 30 36H89Z"
										fill="var(--color-accent)"
										opacity=".44"
									/>
									<rect
										x="90"
										y="123"
										width="91"
										height="7"
										rx="3.5"
										fill="var(--color-ink)"
										opacity=".76"
									/>
									<rect
										x="90"
										y="139"
										width="119"
										height="5"
										rx="2.5"
										fill="var(--color-muted)"
										opacity=".4"
									/>
									<rect
										x="90"
										y="151"
										width="78"
										height="5"
										rx="2.5"
										fill="var(--color-muted)"
										opacity=".28"
									/>
									<g transform="rotate(-7 57 98)">
										<rect
											x="20"
											y="69"
											width="72"
											height="59"
											rx="14"
											fill="var(--color-reader)"
											stroke="var(--color-line)"
											stroke-width="1.5"
										/>
										<rect
											x="28"
											y="77"
											width="56"
											height="42"
											rx="9"
											fill="var(--color-accent)"
											opacity=".18"
										/>
										<path
											d="m49 88 16 10-16 10V88Z"
											fill="var(--color-accent)"
										/>
									</g>
									<g transform="rotate(6 267 76)">
										<rect
											x="229"
											y="49"
											width="72"
											height="55"
											rx="14"
											fill="var(--color-reader)"
											stroke="var(--color-line)"
											stroke-width="1.5"
										/>
										<path
											d="M241 77h3m5-8v16m6-12v8m6-14v20m6-13v6m6-10v14m6-7v2m6-12v10"
											stroke="var(--color-accent)"
											stroke-width="3"
											stroke-linecap="round"
										/>
									</g>
									<circle cx="251" cy="148" r="19" fill="var(--color-ink)" />
									<path
										d="m248 140 11 8-11 8v-16Z"
										fill="var(--color-canvas)"
									/>
								</svg>
								<p
									class="inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-accent"
								>
									Your library
								</p>
								<h2
									class="mt-4 text-2xl font-bold leading-tight text-ink md:text-3xl"
								>
									What would you like to catch up on?
								</h2>
								<p
									class="mx-auto mt-3 max-w-[36ch] text-base leading-relaxed text-muted"
								>
									Choose a source to browse its latest posts, videos, or
									episodes. Add one if your library is empty.
								</p>
								<button
									type="button"
									class="{primaryButtonClass} mt-6"
									onclick={() => reader.setAddOpen(true)}
								>
									<span>Add a subscription</span>
									<span
										class="grid size-7 place-items-center rounded-full bg-canvas/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5"
									>
										<PlusIcon size={17} weight="regular" aria-hidden="true" />
									</span>
								</button>
							</div>
						</div>
					{:else}
						<div
							class="grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)]"
						>
							<div class={['h-full min-h-0', data.post && 'hidden']}>
								<PostList
									items={visibleItems}
									totalCount={data.items.length}
									podcastArtwork={$reader.artwork}
									sourceName={openTitle}
									sourceKind={selectedFeed?.kind}
									sourceLink={data.source}
									kind={data.kind}
									selectedPostId={data.post}
									error={data.itemsError}
									busy={$reader.busy}
									heading={data.post ? 'h2' : 'h1'}
									showBack={true}
									onCollection={reader.toggleCollection}
									onToggle={reader.toggleRead}
									onUnsubscribe={() => reader.unsubscribe(data.source)}
								>
									{#snippet toolbar()}
										<ReaderToolbar
											value={$filters}
											onChange={filters.set}
											scope="posts"
											view={data.source}
											sources={Array.from(
												new Map(
													data.items.map((item) => [
														item.rssLink,
														{
															value: item.rssLink,
															label:
																item.sourceTitle ?? sourceHost(item.rssLink),
														},
													]),
												).values(),
											)}
										/>
									{/snippet}
									{#snippet status()}
										{#if selectedFeed}<RefreshStatus
												feed={selectedFeed}
												now={$reader.now}
												busy={$reader.busy}
												onRefresh={reader.refresh}
											/>{/if}
									{/snippet}
								</PostList>
							</div>
							{#if data.post}
								<div class="h-full min-h-0">
									{#if selectedPost}
										<PostReader
											post={selectedPost}
											sourceName={selectedPost.sourceTitle ?? openTitle}
											onSubscribe={() => {
												reader.setAddOpen(true)
												reader.setAddLink(selectedPost!.rssLink)
											}}
											sourceKind={selectedPost.kind ?? selectedFeed?.kind}
											backHref={readerHref({
												kind: data.kind,
												source: data.source,
											})}
											busy={$reader.busy}
											onCollection={(collection) =>
												reader.toggleCollection(
													selectedPost!.postId,
													collection,
												)}
											onToggle={() => reader.toggleRead()}
										/>
									{:else}
										<p
											class="px-4 py-10 text-base text-accent md:px-10"
											role="status"
										>
											This post is not in the source.
										</p>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
				</section>
			</div>
		</main>
	</div>
	<AddSourceDialog
		state={$reader.add}
		onOpenChange={reader.setAddOpen}
		onLinkInput={reader.setAddLink}
		onPreview={reader.previewSource}
		onAdd={reader.subscribeToSource}
	/>
{/if}
