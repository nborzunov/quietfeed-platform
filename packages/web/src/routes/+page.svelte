<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import { afterNavigate, goto, invalidateAll } from '$app/navigation'
	import { navigating } from '$app/state'
	import {
		ArticleIcon,
		ArrowRightIcon,
		MicrophoneIcon,
		VideoCameraIcon,
	} from 'phosphor-svelte'
	import { onDestroy } from 'svelte'
	import type { Attachment } from 'svelte/attachments'
	import {
		createFilters,
		filterPosts,
		filterSources,
	} from '#lib/reader/filters.ts'
	import { createReaderState } from '#lib/reader/state.ts'
	import AddSourceDialog from '#lib/components/add-source-dialog.svelte'
	import ReaderToolbar from '#lib/components/reader-toolbar.svelte'
	import RefreshStatus from '#lib/components/refresh-status.svelte'
	import EmptyState from '#lib/components/empty-state.svelte'
	import PostList from '#lib/components/post-list.svelte'
	import PostReader from '#lib/components/post-reader.svelte'
	import Rail from '#lib/components/rail.svelte'
	import SourceColumn from '#lib/components/source-column.svelte'
	import { unreadTotal } from '#lib/reader/unread.ts'
	import {
		applyLiveFeeds,
		applyLiveItems,
		createReaderLive,
		isRefreshing,
		pendingPostCount,
	} from '#lib/reader/live.ts'
	import NewPostsBar from '#lib/components/new-posts-bar.svelte'
	import { notificationFeed } from '#lib/notifications/feed.ts'
	import {
		readerHref,
		routeKey,
		UNREAD_PARAM,
		unreadFromParam,
	} from '#lib/reader/href.ts'
	import {
		primaryButtonClass,
		introFeatureClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'
	import { sourceHost, sourceTitle } from '#lib/reader/text.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
	const reload = async () => {
		await invalidateAll()
		// Fresh page data holds the server's state; drop what it supersedes.
		live.loaded()
		void unreadTotal.refresh()
	}
	const reader = createReaderState(() => data, { navigate: goto, reload })
	/** Live counts, refresh status, new Posts and read/Favorite/Later sync. */
	const live = createReaderLive({ context: () => data })
	let accountId = $derived(data.account?.id)
	/** Keeps the Subscriptions badge and the reader live while signed in. */
	const trackUnread: Attachment = () => {
		const id = accountId
		if (!id) return
		unreadTotal.start(id)
		const stopLive = live.start()
		return () => {
			stopLive()
			unreadTotal.stop()
		}
	}
	let liveFeeds = $derived(applyLiveFeeds(data.feeds, $live))
	let liveItems = $derived(applyLiveItems(data.items, $live))
	let newPostCount = $derived(pendingPostCount($live, data.source, data.items))
	const filters = createFilters()
	const sourceFilters = createFilters()
	afterNavigate(({ to }) => {
		live.loaded()
		if (data.account) {
			filters.open(data.account.id, data.source, {
				unread: unreadFromParam(to?.url.searchParams.get(UNREAD_PARAM) ?? null),
			})
			sourceFilters.open(data.account.id, 'sources')
			if (
				data.kind !== $sourceFilters.kind &&
				!to?.url.searchParams.has('kind')
			)
				void reader.selectKind($sourceFilters.kind)
		}
		void reader.loadArtwork(data.source, selectedFeed?.kind, data.items)
		// Opening a Post reads its single-Post Notification, every time.
		if (data.account && data.post && selectedPost)
			void notificationFeed.openedPost(selectedPost.postId)
	})
	let visibleItems = $derived(filterPosts(liveItems, $filters, data.source))
	let visibleFeeds = $derived(filterSources(liveFeeds, $sourceFilters))
	onDestroy(reader.dispose)

	let selectedFeed = $derived(
		liveFeeds.find((feed) => feed.rssLink === data.source) ?? null,
	)
	let selectedPost = $derived(
		liveItems.find((item) => item.postId === data.post) ?? null,
	)
	let openTitle = $derived(
		data.source === 'favorite'
			? m.favorites
			: data.source === 'later'
				? m.later
				: selectedFeed
					? sourceTitle(selectedFeed.feedTitle, selectedFeed.rssLink)
					: data.source.startsWith('r_')
						? m.sourceUnavailable
						: sourceHost(data.source),
	)
	let documentTitle = $derived.by(() => {
		const postTitle = selectedPost?.title?.trim()
		if (postTitle) return postTitle
		if (data.source) return openTitle
		return m.subscriptions
	})
	let openingSource = $derived.by(() => {
		const next = navigating.to
		if (!next || next.url.pathname !== '/') return false
		const nextSource = next.url.searchParams.get('source') ?? ''
		return nextSource !== data.source && nextSource !== routeKey(data.source)
	})
</script>

<svelte:head>
	<title>{documentTitle}</title>
</svelte:head>

{#if !data.account && data.connection}
	<!-- The account couldn't be read (the banner above says why and retries):
	     wait calmly instead of showing the signed-out intro. -->
	<main
		id="reader"
		tabindex="-1"
		class="grid min-h-dvh place-items-center bg-canvas px-4 py-8 outline-none sm:px-6"
	>
		<section class="w-full max-w-sm">
			<a
				href="/"
				class="inline-flex min-h-11 items-center text-base font-semibold text-muted transition-colors duration-(--duration-control) ease-control hover:text-ink"
			>
				{m.mediaCrawler}
			</a>
			<h1 class="mt-8 text-3xl font-bold leading-tight text-ink">
				{m.errors.readerWaitingTitle}
			</h1>
			<p class="mt-3 text-base leading-relaxed text-muted">
				{m.errors.readerWaitingDescription}
			</p>
		</section>
	</main>
{:else if !data.account}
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
				class="inline-flex min-h-11 w-fit items-center rounded-full px-3 text-base font-bold text-ink transition-colors duration-(--duration-control) ease-control hover:bg-hover"
			>
				{m.mediaCrawler}
			</a>
			<div class="max-w-xl py-14 md:py-24">
				<p
					class="inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-accent"
				>
					{m.yourReadingSpace}
				</p>
				<h1
					class="mt-5 text-4xl font-bold leading-[1.08] tracking-tight text-ink sm:text-5xl md:text-6xl"
				>
					{m.everythingYouFollowInOneReader}
				</h1>
				<p class="mt-5 max-w-[42ch] text-lg leading-relaxed text-muted">
					{m.readerIntroduction}
				</p>
				<a href="/sign-in" class="{primaryButtonClass} mt-8">
					<span>{m.signIn}</span>
					<ButtonIcon>
						<ArrowRightIcon size={17} weight="regular" aria-hidden="true" />
					</ButtonIcon>
				</a>
			</div>
			<p class="text-sm font-medium text-muted">
				{m.readerTagline}
			</p>
		</section>
		<aside
			class="flex flex-col justify-center gap-3 bg-sunken px-5 py-8 sm:px-8 md:min-h-[100dvh] md:px-10 md:py-14"
			aria-label={m.supportedSubscriptions}
		>
			<p class="mb-2 text-sm font-bold uppercase tracking-[0.14em] text-muted">
				{m.threeWaysToFollow}
			</p>
			<div class="grid gap-2.5">
				<div class={introFeatureClass}>
					<span
						class="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"
					>
						<ArticleIcon size={22} weight="regular" aria-hidden="true" />
					</span>
					<span>
						<span class="block text-base font-bold text-ink">
							{m.posts}
						</span><span class="block text-sm text-muted">
							{m.articlesAndRSSFeeds}
						</span>
					</span>
				</div>
				<div class={introFeatureClass}>
					<span
						class="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"
					>
						<VideoCameraIcon size={22} weight="regular" aria-hidden="true" />
					</span>
					<span>
						<span class="block text-base font-bold text-ink">
							{m.video}
						</span><span class="block text-sm text-muted">
							{m.youTubeChannels}
						</span>
					</span>
				</div>
				<div class={introFeatureClass}>
					<span
						class="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent"
					>
						<MicrophoneIcon size={22} weight="regular" aria-hidden="true" />
					</span>
					<span>
						<span class="block text-base font-bold text-ink">
							{m.podcast}
						</span><span class="block text-sm text-muted">
							{m.spotifyShows}
						</span>
					</span>
				</div>
			</div>
		</aside>
	</main>
{:else}
	<div
		{@attach trackUnread}
		class="mobile-app-shell grid h-[100dvh] min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)_4.5rem] overflow-hidden md:grid-cols-[4.25rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]"
	>
		<Rail
			view={data.source}
			email={data.account.email}
			addOpen={$reader.add.open}
			unread={$unreadTotal}
			notificationUnread={$notificationFeed.unreadCount}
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
					aria-label={m.subscriptions}
				>
					<div class="min-h-0 flex-1">
						<SourceColumn
							feeds={visibleFeeds}
							totalCount={data.feeds.length}
							notificationUnread={$notificationFeed.unreadCount}
							kind={data.kind}
							source={data.source}
							onSelectKind={(kind) => {
								sourceFilters.set({ kind })
								void reader.selectKind(kind)
							}}
							error={data.error}
							busy={$reader.busy}
							onRetry={reader.retryPosts}
							onAdd={() => reader.setAddOpen(true)}
							emailEnabled={data.emailEnabled}
							onNotify={reader.changeNotify}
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
					aria-label={m.posts}
					aria-busy={openingSource}
				>
					{#if openingSource}
						<p class="sr-only" role="status">{m.loadingPosts}</p>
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
						<!-- An empty library offers Add in the Subscriptions column beside it. -->
						<EmptyState
							class="grid h-full place-items-center overflow-y-auto"
							title={data.feeds.length
								? m.chooseASourceToStartReading
								: m.whatWouldYouLikeToCatchUpOn}
							description={data.feeds.length
								? m.chooseSourceDescription
								: m.addASourceToBrowseItsPostsVideosOrEpisodes}
						/>
					{:else}
						<div
							class="grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)]"
						>
							<div class={['h-full min-h-0', data.post && 'hidden']}>
								<PostList
									onRetry={reader.retryPosts}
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
									notify={selectedFeed?.notify ?? false}
									notifyEmail={selectedFeed?.notifyEmail ?? false}
									emailEnabled={data.emailEnabled}
									onNotify={(change) =>
										reader.changeNotify(data.source, change)}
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
												refreshing={isRefreshing($live, data.source)}
												onRefresh={reader.refresh}
											/><NewPostsBar
												count={newPostCount}
												busy={$reader.busy}
												onShow={reader.retryPosts}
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
										<EmptyState
											title={m.postUnavailable}
											description={m.missingPostDescription}
										>
											<a
												class={textButtonClass}
												href={readerHref({
													kind: data.kind,
													source: data.source,
												})}
											>
												{m.backToPosts}
											</a>
										</EmptyState>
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
		onEdit={reader.editSourceLink}
		onAdd={reader.subscribeToSource}
	/>
{/if}
