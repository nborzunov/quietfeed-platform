<script lang="ts">
	import {
		ArrowLeftIcon,
		ArrowSquareOutIcon,
		CheckCircleIcon,
		HeartIcon,
		ClockIcon,
	} from 'phosphor-svelte'
	import type { FeedItem, SourceKind } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import MediaPlayer from '#lib/components/media-player.svelte'
	import { articleHtml } from '#lib/reader/html.ts'
	import { spotifyEpisodeId, youtubeId } from '#lib/reader/media.ts'
	import { primaryButtonClass, quietButtonClass } from '#lib/reader/styles.ts'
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
	class="motion-rise h-full overflow-y-auto px-4 py-6 sm:px-6 md:px-8 md:py-10 2xl:px-12 2xl:py-12"
>
	<a
		href={backHref}
		class="mb-6 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-base font-semibold text-muted transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-hover hover:text-ink"
	>
		<ArrowLeftIcon size={16} weight="regular" aria-hidden="true" />
		Back to posts
	</a>

	<h1
		class="max-w-[36ch] text-[clamp(2rem,4vw,2.75rem)] font-bold leading-[1.08] tracking-tight text-ink"
	>
		{title}
	</h1>
	<p
		class="mt-5 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-muted"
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

	<div class="mt-6 flex flex-wrap gap-2.5">
		<button
			class="{quietButtonClass} aria-pressed:border-accent/30 aria-pressed:bg-accent-soft aria-pressed:text-accent"
			aria-pressed={!!post.favoriteAt}
			disabled={busy}
			onclick={() => onCollection('favorite')}
		>
			<HeartIcon
				size={19}
				weight={post.favoriteAt ? 'fill' : 'regular'}
				aria-hidden="true"
			/>
			{post.favoriteAt ? 'Favorited' : 'Favorite'}
		</button>
		<button
			class="{quietButtonClass} aria-pressed:border-accent/30 aria-pressed:bg-accent-soft aria-pressed:text-accent"
			aria-pressed={!!post.laterAt}
			disabled={busy}
			onclick={() => onCollection('later')}
		>
			<ClockIcon
				size={19}
				weight={post.laterAt ? 'fill' : 'regular'}
				aria-hidden="true"
			/>
			{post.laterAt ? 'Saved for Later' : 'Later'}
		</button>
		<button
			type="button"
			class={post.read ? quietButtonClass : primaryButtonClass}
			disabled={busy}
			onclick={onToggle}
		>
			{post.read ? 'Mark unread' : 'Mark read'}
			<span
				class="grid size-7 place-items-center rounded-full bg-canvas/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
			>
				<CheckCircleIcon size={17} weight="regular" aria-hidden="true" />
			</span>
		</button>
		{#if original}
			<a
				class={quietButtonClass}
				href={original}
				target="_blank"
				rel="noreferrer"
			>
				Open original
				<span
					class="grid size-7 place-items-center rounded-full bg-sunken transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5 group-hover:-translate-y-px"
				>
					<ArrowSquareOutIcon size={17} weight="regular" aria-hidden="true" />
				</span>
			</a>
		{/if}
	</div>

	{#if playable}
		<div class="mt-8 w-full max-w-[38rem]">
			<MediaPlayer link={post.link} {title} />
		</div>
	{/if}

	{#if html}
		<!-- articleHtml sanitizes feed markup before it is rendered. -->
		<div class="prose mt-8 max-w-[75ch] prose-headings:font-sans">
			{@html html}
		</div>
	{:else if snippet}
		<p class="mt-8 max-w-[75ch] text-lg leading-relaxed text-ink">{snippet}</p>
	{:else if !playable}
		<p class="mt-8 text-base text-muted">This post has no written content.</p>
	{/if}
</article>
