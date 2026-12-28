<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ClockIcon, HeartIcon } from 'phosphor-svelte'
	import type { PostSummary, SearchResult } from '#lib/api.ts'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import MarkedText from './marked-text.svelte'
	import { formatWhen, sourceTitle } from '#lib/reader/text.ts'

	/** One Post found by global search: what matched, where it is from and its marks. */
	let {
		result,
		post,
		compact = false,
	}: {
		result: SearchResult
		/** The result's Post with its latest read, Favorite and Later. */
		post: PostSummary
		/** The overlay's one-line title and excerpt. */
		compact?: boolean
	} = $props()

	let untitled = $derived(!result.title.some(({ text }) => text.trim()))
</script>

{#if !post.read}
	<span
		class={[
			'pointer-events-none absolute left-1.5 w-0.75 rounded-full bg-accent',
			compact ? 'top-3 bottom-3' : 'top-4 bottom-4',
		]}
		data-unread-dot
	></span><span class="sr-only">{m.unread}.</span>
{/if}
<span
	class={[
		'text-base leading-snug',
		compact ? 'line-clamp-1' : 'line-clamp-2',
		post.read ? 'font-semibold text-muted' : 'font-bold text-ink',
	]}
	data-result-title
>
	{#if untitled}{m.untitledPost}{:else}<MarkedText pieces={result.title} />{/if}
</span>
{#if result.excerpt.length > 0}
	<span
		class={[
			'mt-1 text-sm leading-relaxed text-muted',
			compact ? 'line-clamp-1' : 'line-clamp-2',
		]}
		data-result-excerpt
	>
		<MarkedText pieces={result.excerpt} />
	</span>
{/if}
<span
	class="mt-1.5 flex min-w-0 items-center gap-x-2 text-xs font-semibold tracking-wide text-muted"
>
	<span class="shrink-0"><KindIcon kind={post.kind} size={14} /></span>
	<span class="truncate">{sourceTitle(post.sourceTitle, post.rssLink)}</span>
	{#if post.pubDate}<time class="shrink-0" datetime={post.pubDate}>
			{formatWhen(post.pubDate)}
		</time>{/if}
	{#if post.favoriteAt}<HeartIcon
			class="shrink-0"
			size={13}
			weight="fill"
			aria-label={m.inFavoritesMark}
		/>{/if}
	{#if post.laterAt}<ClockIcon
			class="shrink-0"
			size={13}
			weight="fill"
			aria-label={m.inLaterMark}
		/>{/if}
</span>
