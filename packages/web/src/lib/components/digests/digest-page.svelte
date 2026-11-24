<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowLeftIcon } from 'phosphor-svelte'
	import { onDestroy, onMount, untrack } from 'svelte'
	import DigestView from '#lib/components/digests/digest-view.svelte'
	import EmptyState from '#lib/components/empty-state.svelte'
	import { createDigestState } from '#lib/digests/state.ts'
	import { digestDate, digestTitle } from '#lib/digests/format.ts'
	import { iconButtonClass, quietButtonClass } from '#lib/reader/styles.ts'

	let { digestId, userId }: { digestId: string; userId: string } = $props()

	// The page keys this container by Digest id, so the ids are fixed here.
	const digest = createDigestState(untrack(() => ({ digestId, userId })))
	onMount(() => {
		void digest.load()
		return digest.listen()
	})
	onDestroy(digest.dispose)

	let detail = $derived($digest.detail)
	let title = $derived(detail ? digestTitle(detail.digest) : m.digests.digest)
</script>

<svelte:head>
	<title>{title} {m.pageTitleSuffix}</title>
</svelte:head>
<main
	id="reader"
	tabindex="-1"
	class="mx-auto max-w-2xl px-4 py-6 outline-none sm:px-6 sm:py-10"
>
	<header class="flex items-start gap-3">
		<a
			href="/digests"
			class={iconButtonClass}
			aria-label={m.digests.backToHistory}
		>
			<ArrowLeftIcon size={22} aria-hidden="true" />
		</a>
		{#if detail}
			<div class="min-w-0 pt-1">
				<h1 class="text-xl font-bold text-ink">{title}</h1>
				<p class="mt-0.5 text-sm text-muted">{digestDate(detail.digest)}</p>
			</div>
		{:else}
			<h1 class="pt-1 text-xl font-bold text-ink">
				{title}
			</h1>
		{/if}
	</header>

	{#if $digest.status === 'loading'}
		<p class="sr-only" role="status">{m.digests.loadingDigest}</p>
		<div class="mt-6 grid gap-2" aria-hidden="true">
			{#each [0, 1, 2, 3, 4] as index (index)}
				<div class="motion-rise flex items-center gap-3 py-3" style:--i={index}>
					<div class="size-14 rounded-xl bg-sunken"></div>
					<div class="grid flex-1 gap-2">
						<div class="h-4 w-4/5 rounded-full bg-hover"></div>
						<div class="h-3 w-2/5 rounded-full bg-sunken"></div>
					</div>
				</div>
			{/each}
		</div>
	{:else if $digest.status === 'missing'}
		<div class="mt-6">
			<EmptyState
				illustration="search"
				title={m.digests.missingTitle}
				description={m.digests.missingDescription}
			>
				<a href="/digests" class={quietButtonClass}>{m.digests.history}</a>
			</EmptyState>
		</div>
	{:else if $digest.status === 'error'}
		<div class="mt-6">
			<p class="text-base text-accent" role="status">{$digest.message}</p>
			<button
				type="button"
				class="{quietButtonClass} mt-3"
				onclick={digest.load}
			>
				{m.retry}
			</button>
		</div>
	{:else if detail}
		{#if $digest.message}
			<p
				class="mt-4 rounded-xl bg-accent-soft px-3 py-2 text-base text-accent"
				role="status"
			>
				{$digest.message}
			</p>
		{/if}
		<DigestView
			{detail}
			filter={$digest.filter}
			busy={$digest.busy}
			onFilter={digest.setFilter}
			onToggle={digest.toggleRead}
			onCollection={digest.toggleCollection}
		/>
	{/if}
</main>
