<script lang="ts">
	// PROTOTYPE (#30), throwaway.
	import { ArrowLeftIcon } from 'phosphor-svelte'
	import { formatWhen } from '#lib/reader/text.ts'
	import type { ProtoPost } from './data.ts'
	let {
		post,
		backLabel,
		onBack,
	}: { post: ProtoPost; backLabel: string; onBack: () => void } = $props()
</script>

<article class="h-full overflow-y-auto px-5 py-6 md:px-10 md:py-10">
	<div class="mx-auto max-w-2xl">
		<button
			type="button"
			class="-ml-2 inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-muted hover:bg-hover hover:text-ink"
			onclick={onBack}
		>
			<ArrowLeftIcon size={18} aria-hidden="true" />{backLabel}
		</button>
		<h1 class="mt-4 text-3xl leading-tight font-bold text-ink">{post.title}</h1>
		<p class="mt-3 text-sm font-semibold text-muted">
			{post.sourceTitle} · {formatWhen(post.pubDate)}
		</p>
		<div class="prose mt-6 max-w-none"><p>{post.content}</p></div>
	</div>
</article>
