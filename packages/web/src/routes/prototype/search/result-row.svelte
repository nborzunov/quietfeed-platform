<script lang="ts">
	// PROTOTYPE (#30), throwaway.
	import { ClockIcon, HeartIcon } from 'phosphor-svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import { formatWhen } from '#lib/reader/text.ts'
	import type { Piece, Result } from './data.ts'

	let {
		result,
		selected = false,
		compact = false,
		id,
		onOpen,
	}: {
		result: Result
		selected?: boolean
		/** Overlay rows: one-line title and excerpt. */
		compact?: boolean
		id?: string
		onOpen: () => void
	} = $props()
	let post = $derived(result.post)
</script>

{#snippet marked(list: Piece[])}{#each list as piece, i (i)}{#if piece.hit}<mark
				class="rounded-sm bg-accent-soft font-bold text-ink"
			>
				{piece.text}
			</mark>{:else}{piece.text}{/if}{/each}{/snippet}

<button
	{id}
	type="button"
	onclick={onOpen}
	class={[
		'relative block w-full rounded-2xl pr-4 pl-6 text-left transition-colors duration-(--duration-control) ease-control',
		compact ? 'py-2.5' : 'py-3.5',
		selected ? 'bg-accent-soft/65' : 'hover:bg-hover',
	]}
	aria-current={selected ? 'true' : undefined}
>
	{#if !post.read}<span
			class="absolute top-4 bottom-4 left-1.5 w-0.75 rounded-full bg-accent"
		></span><span class="sr-only">Unread.</span>{/if}
	<span
		class={[
			'leading-snug',
			compact ? 'line-clamp-1 text-base' : 'line-clamp-2 text-[1.0625rem]',
			post.read ? 'font-semibold text-muted' : 'font-bold text-ink',
		]}
	>
		{@render marked(result.title)}
	</span>
	<span
		class={[
			'mt-1 text-sm leading-relaxed text-muted',
			compact ? 'line-clamp-1' : 'line-clamp-2',
		]}
	>
		{@render marked(result.excerpt)}
	</span>
	<span
		class="mt-1.5 flex items-center gap-x-2 text-xs font-semibold tracking-wide text-muted"
	>
		<KindIcon kind={post.kind} size={14} />
		<span class="truncate">{post.sourceTitle}</span>
		<time class="shrink-0" datetime={post.pubDate}>
			{formatWhen(post.pubDate)}
		</time>
		{#if post.favoriteAt}<HeartIcon
				size={13}
				weight="fill"
				aria-label="In Favorites"
			/>{/if}
		{#if post.laterAt}<ClockIcon
				size={13}
				weight="fill"
				aria-label="Saved for Later"
			/>{/if}
	</span>
</button>
