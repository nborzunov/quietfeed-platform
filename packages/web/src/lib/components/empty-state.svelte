<script lang="ts">
	import EmptyIllustration from './empty-illustration.svelte'
	import type { Snippet, ComponentProps } from 'svelte'
	let {
		title,
		description,
		children,
		illustration = 'posts',
	}: {
		title: string
		description: string
		children?: Snippet
		illustration?: ComponentProps<typeof EmptyIllustration>['variant']
	} = $props()
</script>

<div
	class="mx-auto grid w-full max-w-md justify-items-center gap-3 px-5 py-8 text-center"
>
	<EmptyIllustration variant={illustration} />
	<h2 class="text-lg font-bold leading-tight text-ink">{title}</h2>
	<p class="max-w-sm text-base leading-relaxed text-muted">{description}</p>
	{#if children}{@render children()}{/if}
</div>
