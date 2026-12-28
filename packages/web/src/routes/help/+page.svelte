<script lang="ts">
	import GuideList from '#lib/components/help/guide-list.svelte'
	import HelpPage from '#lib/components/help/help-page.svelte'
	import { guidesFor } from '#lib/help/guides.ts'
	import { guideHref, INTEGRATIONS_HREF } from '#lib/help/href.ts'
	import { messages as m } from '#lib/i18n/en.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()

	const pages = $derived([
		...guidesFor(data.account?.searchEnabled ?? false).map((guide) => ({
			...guide,
			href: guideHref(guide.slug),
		})),
		{ ...m.help.integrations, href: INTEGRATIONS_HREF },
	])
</script>

<svelte:head>
	<title>{m.help.title} {m.pageTitleSuffix}</title>
</svelte:head>

<HelpPage
	account={data.account}
	title={m.help.title}
	back={{ href: '/', label: m.help.backToReader }}
>
	<GuideList {pages} />
</HelpPage>
