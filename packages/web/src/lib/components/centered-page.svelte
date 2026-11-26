<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import type { Snippet } from 'svelte'

	/**
	 * A page outside the reader with one message and its actions (sign-in, the
	 * email unsubscribe page, the error route, a reader that is on its way):
	 * a centred column on the canvas with the product name, a title and content.
	 */
	let {
		title,
		children,
	}: {
		title: string
		children?: Snippet
	} = $props()
</script>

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
		<h1 class="mt-8 break-words text-3xl font-bold leading-tight text-ink">
			{title}
		</h1>
		{#if children}{@render children()}{/if}
	</section>
</main>
