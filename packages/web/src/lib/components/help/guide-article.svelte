<script lang="ts">
	import type { Snippet } from 'svelte'
	import type { Guide } from '#lib/help/guides.ts'
	import { quietButtonClass } from '#lib/reader/styles.ts'

	let {
		guide,
		actionAvailable,
		children,
	}: {
		guide: Guide
		/** The guide's action needs an account. */
		actionAvailable: boolean
		/** Live content after the text, such as the reader's current keys. */
		children?: Snippet
	} = $props()
</script>

<p class="mt-4 text-base leading-relaxed text-muted">{guide.summary}</p>
{#each guide.sections as section (section.heading)}
	<h2 class="mt-8 text-lg font-bold text-ink">{section.heading}</h2>
	{#if section.steps}
		<ol
			class="mt-2 grid list-decimal gap-2 pl-6 text-base leading-relaxed text-ink"
		>
			{#each section.steps as step (step)}
				<li>{step}</li>
			{/each}
		</ol>
	{/if}
	{#each section.paragraphs ?? [] as paragraph (paragraph)}
		<p class="mt-2 text-base leading-relaxed text-ink">{paragraph}</p>
	{/each}
{/each}
{@render children?.()}
{#if guide.action && actionAvailable}
	<a href={guide.action.href} class="{quietButtonClass} mt-8">
		{guide.action.label}
	</a>
{/if}
