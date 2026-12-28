<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import {
		afterNavigate,
		beforeNavigate,
		goto,
		invalidateAll,
	} from '$app/navigation'
	import { navigating, page } from '$app/state'
	import { onDestroy, onMount } from 'svelte'
	import { get } from 'svelte/store'
	import type { Attachment } from 'svelte/attachments'
	import { Tabs } from 'bits-ui'
	import AddSourceDialog from '#lib/components/add-source-dialog.svelte'
	import AppShell from '#lib/components/app-shell.svelte'
	import EmptyState from '#lib/components/empty-state.svelte'
	import KindTabs from '#lib/components/kind-tabs.svelte'
	import LoadError from '#lib/components/load-error.svelte'
	import PostReader from '#lib/components/post-reader.svelte'
	import ChoiceMenu from '#lib/components/search/choice-menu.svelte'
	import ResultsList from '#lib/components/search/results-list.svelte'
	import SearchField from '#lib/components/search/search-field.svelte'
	import { scrollMemory } from '#lib/navigation/scroll-memory.ts'
	import type { KindFilter } from '#lib/reader/href.ts'
	import { applyLiveItems } from '#lib/reader/live.ts'
	import type { PlayerControls } from '#lib/reader/playback.ts'
	import { latestOpenedPost } from '#lib/reader/session.ts'
	import { textButtonClass } from '#lib/reader/styles.ts'
	import { sourceKind, sourceTitle } from '#lib/reader/text.ts'
	import { searchHref, searchPlace, sortFromParam } from '#lib/search/place.ts'
	import {
		createSearchSession,
		followedPlace,
		withOpenChange,
	} from '#lib/search/session.ts'
	import { searchOverlay } from '#lib/search/overlay.ts'
	import { searchShortcuts } from '#lib/search/shortcuts.ts'
	import {
		arrowsFree,
		focusGlobalSearch,
		focusOpenPost,
		readerHasFocus,
	} from '#lib/shortcuts/focus.ts'
	import { finePointer } from '#lib/shortcuts/pointer.ts'
	import { useShortcuts } from '#lib/shortcuts/state.ts'
	import type { PageProps } from './$types'

	const scroll = scrollMemory({
		results: '[data-scroll-viewport]',
		post: '[data-reader]',
	})
	export const snapshot = { capture: scroll.capture, restore: scroll.restore }
	onMount(() => scroll.track())
	beforeNavigate(({ willUnload, complete }) => {
		scroll.freeze()
		if (!willUnload) session.leaving(complete)
	})

	let { data }: PageProps = $props()
	let place = $derived(followedPlace(searchPlace(page.url), data.feeds))
	/** The page's state and the rules between its parts (`session.ts`). */
	const session = createSearchSession(
		() => ({
			account: data.account,
			place,
			feeds: data.feeds,
			openedPost: data.openedPost,
		}),
		{
			navigate: (href, { replace }) => goto(href, { replace, reset: false }),
			back: () => history.back(),
			isLoading: () => navigating.to !== null,
			reloadPage: invalidateAll,
		},
	)
	const { results, typed, reader, live, playback, focusPost, openChange } =
		session

	/** The reader asked for the field while a Post covered it. */
	let wantsField = false
	/** The shortcut and the navigation's Search focus the field here instead of opening the overlay. */
	onMount(() =>
		searchOverlay.onPage(() => {
			if (focusGlobalSearch()) return
			wantsField = true
			session.closePost()
		}),
	)
	afterNavigate((navigation) => {
		scroll.resume()
		const entered = navigation.from?.route.id !== '/search'
		session.arrived()
		// From the overlay, focus goes to the Post it opened; otherwise coming here
		// to search starts in the field. Coming Back, or to a shown search on a
		// phone, leaves the focus alone.
		const fromOverlay = entered && navigation.type === 'goto'
		if (fromOverlay && place.post) focusOpenPost()
		else if (
			wantsField ||
			fromOverlay ||
			(entered &&
				!place.post &&
				navigation.type !== 'popstate' &&
				(!place.q || get(finePointer)))
		)
			focusGlobalSearch()
		wantsField = false
	})
	onDestroy(session.dispose)

	let posts = $derived(
		applyLiveItems(
			$results.results.map(({ post }) => post),
			$live,
		),
	)
	/** The open Post with the results' and other tabs' latest read, Favorite and Later. */
	let openPost = $derived(
		latestOpenedPost(
			{
				openedPost: withOpenChange(data.openedPost, $openChange),
				post: place.post,
			},
			posts,
			$live,
		),
	)
	let sources = $derived([
		{ value: '', label: m.allSources },
		...data.feeds
			.filter(
				(feed) => place.kind === 'all' || sourceKind(feed.kind) === place.kind,
			)
			.map((feed) => ({
				value: feed.rssLink,
				label: sourceTitle(feed.feedTitle, feed.rssLink),
			}))
			.sort((a, b) => a.label.localeCompare(b.label)),
	])
	const orders = [
		{ value: 'best', label: m.search.best },
		{ value: 'newest', label: m.search.newest },
		{ value: 'oldest', label: m.search.oldest },
	]

	/** Tells the session when the page's data changes, with or without a navigation. */
	const trackData: Attachment = () => session.received()
	const trackLive: Attachment = () => session.connect()
	/** The player's API answered, so the reader shows the player keys. */
	let playerKeys = $state(false)
	function attachPlayer(controls: PlayerControls, postId: string) {
		const release = playback.attach(controls, postId)
		if (!release) return () => {}
		playerKeys = true
		return () => {
			release()
			playerKeys = false
		}
	}
	/** Saves the position when the page is hidden or closed. */
	const trackPlayback: Attachment = () => {
		const flush = () => {
			if (document.visibilityState === 'hidden') playback.flush()
		}
		window.addEventListener('pagehide', playback.flush)
		document.addEventListener('visibilitychange', flush)
		return () => {
			window.removeEventListener('pagehide', playback.flush)
			document.removeEventListener('visibilitychange', flush)
		}
	}
	const pageKeys: Attachment = () =>
		useShortcuts({
			...playback.shortcuts({ readerHasFocus, arrowsFree }),
			...searchShortcuts(
				() => ({
					post: place.post,
					focusPostId: $focusPost?.postId ?? '',
					items: posts,
					openPost,
					hasMore: $results.hasMore,
					busy: $reader.busy,
				}),
				{
					openPost: session.openPost,
					closePost: session.closePost,
					toggleRead: (postId) => void reader.toggleRead(postId),
					toggleCollection: (postId, collection) =>
						void reader.toggleCollection(postId, collection),
					openOriginal: (url) =>
						void window.open(url, '_blank', 'noopener,noreferrer'),
					loadMore: () => void results.loadMore(),
				},
			),
		})
</script>

<svelte:window onpopstate={session.wentBack} />

<svelte:head>
	<title>{openPost?.title?.trim() || m.search.title}</title>
</svelte:head>

<AppShell account={data.account} view="search">
	<main
		id="reader"
		tabindex="-1"
		class="flex h-full min-h-0 bg-reader outline-none"
		{@attach trackData}
		{@attach trackLive}
		{@attach trackPlayback}
		{@attach pageKeys}
	>
		<section
			class={[
				'min-h-0 min-w-0 flex-1 lg:block lg:w-96 lg:flex-none lg:border-r lg:border-line 3xl:w-120 4xl:w-136',
				place.post && 'hidden',
			]}
			aria-label={m.search.title}
		>
			<Tabs.Root
				value={place.kind}
				onValueChange={(kind) => session.setKind(kind as KindFilter)}
				class="flex h-full min-h-0 flex-col"
			>
				<header class="shrink-0 border-b border-line/70 px-4 pt-5 pb-3 md:px-5">
					<svelte:element
						this={place.post ? 'h2' : 'h1'}
						class="mb-3 text-xl font-bold text-ink"
					>
						{m.search.nav}
					</svelte:element>
					<SearchField
						value={$typed}
						onType={session.type}
						onSubmit={session.submit}
					/>
					<KindTabs label={m.search.filterByKind} />
					<div class="mt-2 flex min-w-0 items-center justify-between gap-2">
						<ChoiceMenu
							label={m.source}
							value={place.source}
							options={sources}
							onChange={session.setSource}
						/>
						<ChoiceMenu
							label={m.search.order}
							value={place.sort}
							options={orders}
							align="end"
							onChange={(sort) => session.setSort(sortFromParam(sort))}
						/>
					</div>
					<p class="mt-1 min-h-5 px-2 text-sm text-muted" role="status">
						{#if $results.answered && posts.length > 0}{m.search.count(
								$results.count,
							)}{/if}
					</p>
				</header>
				<Tabs.Content value={place.kind} class="flex min-h-0 flex-1 flex-col">
					<ResultsList
						words={place.q.trim()}
						state={$results}
						{posts}
						searchText={data.account.searchText}
						filtered={place.kind !== 'all' || !!place.source}
						openPostId={place.post}
						focusPost={$focusPost}
						hrefOf={(post) => searchHref({ ...place, post })}
						onRetry={results.retry}
						onLoadMore={(options) => void results.loadMore(options)}
						onClearFilters={session.clearFilters}
					/>
				</Tabs.Content>
			</Tabs.Root>
		</section>
		<section
			class={['min-h-0 min-w-0 flex-1', !place.post && 'hidden lg:block']}
			aria-label={m.search.openPost}
		>
			{#if openPost}
				<PostReader
					post={openPost}
					sourceName={sourceTitle(openPost.sourceTitle, openPost.rssLink)}
					sourceKind={openPost.kind}
					backHref={searchHref({ ...place, post: '' })}
					backLabel={m.search.backToResults}
					onBack={session.closePost}
					onSubscribe={() => {
						reader.setAddOpen(true)
						reader.setAddLink(openPost.rssLink)
					}}
					busy={$reader.busy}
					onCollection={(collection) =>
						reader.toggleCollection(openPost.postId, collection)}
					onToggle={() => reader.toggleRead(openPost.postId)}
					playerStart={playback.resumeAt(openPost.postId, openPost.playback)}
					{playerKeys}
					onPlayerReport={playback.report}
					onPlayerControls={attachPlayer}
				/>
			{:else if place.post && data.postError}
				<div class="grid h-full place-items-center px-4">
					<LoadError
						message={data.postError}
						busy={$reader.busy}
						onRetry={reader.retryPosts}
					/>
				</div>
			{:else if place.post}
				<EmptyState
					title={m.postUnavailable}
					description={m.missingPostDescription}
				>
					<a
						class={textButtonClass}
						href={searchHref({ ...place, post: '' })}
						data-sveltekit-replacestate
					>
						{m.search.backToResults}
					</a>
				</EmptyState>
			{:else}
				<p
					class="grid h-full place-items-center px-6 text-center text-base text-muted"
				>
					{m.search.openResult}
				</p>
			{/if}
		</section>
	</main>
</AppShell>
<AddSourceDialog
	state={$reader.add}
	onOpenChange={(open) =>
		open ? reader.setAddOpen(true) : reader.requestCloseAdd()}
	onKeepEditing={reader.keepAdding}
	onDiscard={reader.discardAdd}
	onLinkInput={reader.setAddLink}
	onLinkPaste={reader.pasteAddLink}
	onPreview={reader.previewSource}
	onAdd={reader.subscribeToSource}
/>
