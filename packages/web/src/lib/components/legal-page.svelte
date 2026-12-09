<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import CenteredPage from './centered-page.svelte'

	let {
		document,
	}: {
		document: {
			title: string
			sections: readonly { heading: string; paragraphs: readonly string[] }[]
		}
	} = $props()
</script>

<svelte:head>
	<title>{document.title}</title>
</svelte:head>

<CenteredPage title={document.title}>
	<p class="mt-3 text-base font-semibold text-muted">{m.legal.draft}</p>
	{#each document.sections as section (section.heading)}
		<h2 class="mt-6 text-lg font-bold text-ink">{section.heading}</h2>
		{#each section.paragraphs as paragraph (paragraph)}
			<p class="mt-2 text-base leading-relaxed text-ink">{paragraph}</p>
		{/each}
	{/each}
</CenteredPage>
