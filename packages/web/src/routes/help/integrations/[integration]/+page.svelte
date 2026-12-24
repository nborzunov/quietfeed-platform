<script lang="ts">
	import HelpPage from '#lib/components/help/help-page.svelte'
	import { INTEGRATIONS_HREF } from '#lib/help/href.ts'
	import { messages as m } from '#lib/i18n/en.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

<svelte:head>
	<title>{data.integration.title} {m.pageTitleSuffix}</title>
</svelte:head>

<HelpPage
	account={data.account}
	title={data.integration.title}
	back={{ href: INTEGRATIONS_HREF, label: m.help.integrations.back }}
>
	<p class="mt-4 text-base leading-relaxed text-muted">
		{data.integration.summary}
	</p>
	{#each data.integration.sections as section (section.heading)}
		<h2 class="mt-8 text-lg font-bold text-ink">{section.heading}</h2>
		<ul
			class="mt-2 grid list-disc gap-2 pl-6 text-base leading-relaxed text-ink"
		>
			{#each section.points as point (point)}
				<li>{point}</li>
			{/each}
		</ul>
	{/each}
</HelpPage>
