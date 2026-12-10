<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowLeftIcon } from 'phosphor-svelte'
	import { onDestroy, onMount } from 'svelte'
	import AppShell from '#lib/components/app-shell.svelte'
	import DigestHistory from '#lib/components/digests/digest-history.svelte'
	import { createDigestHistoryState } from '#lib/digests/state.ts'
	import { iconButtonClass } from '#lib/reader/styles.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()

	const history = createDigestHistoryState()
	onMount(() => void history.load())
	onDestroy(history.dispose)
</script>

<svelte:head>
	<title>{m.digests.history} {m.pageTitleSuffix}</title>
</svelte:head>
<AppShell account={data.account}>
	<main
		id="reader"
		tabindex="-1"
		class="mx-auto max-w-2xl px-4 py-6 outline-none sm:px-6 sm:py-10"
	>
		<header class="flex items-center gap-3">
			<a href="/" class={iconButtonClass} aria-label={m.backToSubscriptions}>
				<ArrowLeftIcon size={22} aria-hidden="true" />
			</a>
			<h1 class="text-xl font-bold text-ink">{m.digests.history}</h1>
		</header>
		<DigestHistory
			view={$history}
			onLoadMore={history.loadMore}
			onRetry={history.load}
		/>
	</main>
</AppShell>
