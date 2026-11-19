<script lang="ts">
	import {
		ArrowLeftIcon,
		ArrowSquareOutIcon,
		HeartIcon,
		ClockIcon,
		CheckCircleIcon,
	} from 'phosphor-svelte'
	import type { FeedItem, SourceKind } from '#lib/api.ts'
	import EmptyState from '#lib/components/empty-state.svelte'
	import PostActions from '#lib/components/post-actions.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import MediaPlayer from '#lib/components/media-player.svelte'
	import { articleHtml } from '#lib/reader/html.ts'
	import { spotifyEpisodeId, youtubeId } from '#lib/reader/media.ts'
	import { iconButtonClass } from '#lib/reader/styles.ts'
	import {
		formatWhen,
		httpLink,
		kindLabel,
		plainSnippet,
	} from '#lib/reader/text.ts'

	let {
		post,
		sourceName,
		sourceKind,
		backHref,
		busy,
		onToggle,
		onCollection,
		onSubscribe,
	}: {
		post: FeedItem
		sourceName: string
		sourceKind: SourceKind | undefined
		backHref: string
		busy: boolean
		onSubscribe: () => void
		onCollection: (collection: 'favorite' | 'later') => void
		onToggle: () => void
	} = $props()

	let title = $derived(post.title?.trim() || 'Untitled post')
	let html = $derived(articleHtml(post.content))
	let snippet = $derived(plainSnippet(post.contentSnippet || post.content))
	let original = $derived(httpLink(post.link))
	let playable = $derived(
		youtubeId(post.link) !== null || spotifyEpisodeId(post.link) !== null,
	)
	let when = $derived(formatWhen(post.pubDate))
</script>

<article
	class="@container motion-rise h-full overflow-y-auto px-4 py-4 sm:px-6 md:px-8 2xl:px-12"
>
	<header class="flex items-start gap-3">
		<a
			href={backHref}
			class="{iconButtonClass} shrink-0"
			aria-label="Back to posts"
			title="Back to posts"
		>
			<ArrowLeftIcon size={20} aria-hidden="true" />
		</a>
		<h1
			class="min-w-0 flex-1 text-2xl font-bold leading-tight tracking-tight text-ink sm:text-3xl"
		>
			{title}
		</h1>
		<div class="hidden shrink-0 items-center gap-1 @2xl:flex">
			<button
				class="{iconButtonClass} aria-pressed:border-accent/30 aria-pressed:bg-accent-soft aria-pressed:text-accent"
				aria-label={post.favoriteAt ? 'Favorited' : 'Favorite'}
				title={post.favoriteAt ? 'Remove from Favorites' : 'Add to Favorites'}
				aria-pressed={!!post.favoriteAt}
				disabled={busy}
				onclick={() => onCollection('favorite')}
			>
				<HeartIcon
					size={19}
					weight={post.favoriteAt ? 'fill' : 'regular'}
					aria-hidden="true"
				/>
			</button>
			<button
				class="{iconButtonClass} aria-pressed:border-accent/30 aria-pressed:bg-accent-soft aria-pressed:text-accent"
				aria-label={post.laterAt ? 'Saved for Later' : 'Later'}
				title={post.laterAt ? 'Remove from Later' : 'Save for Later'}
				aria-pressed={!!post.laterAt}
				disabled={busy}
				onclick={() => onCollection('later')}
			>
				<ClockIcon
					size={19}
					weight={post.laterAt ? 'fill' : 'regular'}
					aria-hidden="true"
				/>
			</button>
			<button
				type="button"
				class={iconButtonClass}
				aria-label={post.read ? 'Mark unread' : 'Mark read'}
				title={post.read ? 'Mark unread' : 'Mark read'}
				disabled={busy}
				onclick={onToggle}
			>
				<CheckCircleIcon
					size={20}
					weight={post.read ? 'fill' : 'regular'}
					aria-hidden="true"
				/>
			</button>
			{#if original}
				<a
					class={iconButtonClass}
					aria-label="Open original"
					title="Open original"
					href={original}
					target="_blank"
					rel="noreferrer"
				>
					<ArrowSquareOutIcon size={19} aria-hidden="true" />
				</a>
			{/if}
		</div>
		<div class="shrink-0 @2xl:hidden">
			<PostActions
				{title}
				read={post.read}
				favorite={!!post.favoriteAt}
				later={!!post.laterAt}
				{busy}
				{onToggle}
				{onCollection}
				original={original ?? undefined}
			/>
		</div>
	</header>
	<p
		class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-muted"
	>
		<span
			class="inline-flex min-h-8 items-center gap-2 rounded-full bg-sunken px-3 font-semibold text-ink"
		>
			<KindIcon kind={sourceKind} size={16} />
			<span class="sr-only">{kindLabel(sourceKind)}</span>
			{#if post.sourceUnavailable}<span
					title={post.sourceUnavailable}
					class="text-muted"
				>
					{post.sourceUnavailable}
				</span>{/if}
			{#if post.subscribed === false && post.canSubscribe}<button
					class="text-muted"
					title="You no longer follow this source. Subscribe to follow it again."
					onclick={onSubscribe}
				>
					{sourceName} · Subscribe
				</button>{:else}<span
					class={post.subscribed === false ? 'text-muted' : ''}
					title={post.subscribed === false
						? 'You no longer follow this source'
						: undefined}
				>
					{sourceName}
				</span>{/if}
		</span>
		{#if when}
			<time class="px-1" datetime={post.pubDate}>{when}</time>
		{/if}
	</p>

	{#if playable}
		<div class="mt-5 w-full max-w-[38rem]">
			<MediaPlayer link={post.link} {title} />
		</div>
	{/if}

	{#if html}
		<!-- articleHtml sanitizes feed markup before it is rendered. -->
		<div class="prose mt-5 max-w-[75ch] prose-headings:font-sans">
			{@html html}
		</div>
	{:else if snippet}
		<p class="mt-5 max-w-[75ch] text-lg leading-relaxed text-ink">{snippet}</p>
	{:else if !playable}
		<EmptyState
			title="No written content"
			description={original
				? 'This post has no written content. Use Open original to view it on the Source’s website.'
				: 'This Source did not provide written content.'}
		/>
	{/if}
</article>
