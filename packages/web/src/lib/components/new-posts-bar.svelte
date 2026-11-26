<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowUpIcon } from 'phosphor-svelte'

	/**
	 * "N new Posts" above the open Source's list. New Posts are never inserted
	 * while someone reads; this bar loads them when chosen.
	 */
	let {
		count,
		busy,
		onShow,
	}: { count: number; busy: boolean; onShow: () => void } = $props()
</script>

<div aria-live="polite" class="contents">
	{#if count > 0}
		<button
			type="button"
			class="mt-3 flex min-h-10 w-full items-center justify-between gap-3 rounded-xl bg-accent-soft/70 px-3 text-sm font-semibold text-accent transition-colors duration-(--duration-control) ease-control hover:bg-accent-soft disabled:opacity-45"
			aria-label={m.live.showNewPosts(count)}
			disabled={busy}
			onclick={onShow}
			data-new-posts
		>
			<span class="flex items-center gap-2">
				<ArrowUpIcon size={16} weight="bold" aria-hidden="true" />
				{m.live.newPosts(count)}
			</span>
			<span class="underline underline-offset-2">{m.live.show}</span>
		</button>
	{/if}
</div>
