<script lang="ts">
	import GuideList from '#lib/components/help/guide-list.svelte'
	import HelpPage from '#lib/components/help/help-page.svelte'
	import { guidesFor } from '#lib/help/guides.ts'
	import { messages as m } from '#lib/i18n/en.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

<svelte:head>
	<title>{m.help.title} {m.pageTitleSuffix}</title>
</svelte:head>

<HelpPage
	account={data.account}
	title={m.help.title}
	back={{ href: '/', label: m.help.backToReader }}
>
	<GuideList guides={guidesFor(data.account?.searchEnabled ?? false)} />
</HelpPage>
