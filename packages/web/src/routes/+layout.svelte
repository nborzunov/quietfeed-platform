<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import favicon from '#lib/assets/favicon.svg'
	import type { LayoutProps } from './$types'
	import './layout.css'

	let { data, children }: LayoutProps = $props()
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<div class="min-h-[100dvh] bg-canvas text-ink antialiased">
	<a
		href="#reader"
		class="skip-link rounded-xl bg-ink px-3 py-2 text-base font-bold text-canvas"
	>
		{m.skipToContent}
	</a>
	{#if data.apiDown}
		<p class="bg-accent-soft px-4 py-2 text-base text-accent" role="status">
			{m.theAPIIsNotRunning}
		</p>
	{/if}
	{@render children()}
</div>
