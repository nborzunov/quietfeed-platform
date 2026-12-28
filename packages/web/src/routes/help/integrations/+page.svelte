<script lang="ts">
	import { onMount } from 'svelte'
	import { afterNavigate, beforeNavigate } from '$app/navigation'
	import GuideList from '#lib/components/help/guide-list.svelte'
	import HelpPage from '#lib/components/help/help-page.svelte'
	import { HELP_HREF, integrationHref } from '#lib/help/href.ts'
	import { integrations } from '#lib/help/integrations.ts'
	import { messages as m } from '#lib/i18n/en.ts'
	import { scrollMemory } from '#lib/navigation/scroll-memory.ts'
	import type { PageProps } from './$types'

	/** Signed in, the app shell scrolls rather than the window. */
	const scroll = scrollMemory({ integrations: '[data-shell-viewport]' })
	export const snapshot = { capture: scroll.capture, restore: scroll.restore }
	onMount(() => scroll.track())
	beforeNavigate(() => scroll.freeze())
	afterNavigate(() => scroll.resume())

	let { data }: PageProps = $props()

	const pages = integrations.map((integration) => ({
		...integration,
		href: integrationHref(integration.slug),
	}))
</script>

<svelte:head>
	<title>{m.help.integrations.title} {m.pageTitleSuffix}</title>
</svelte:head>

<HelpPage
	account={data.account}
	title={m.help.integrations.title}
	back={{ href: HELP_HREF, label: m.help.backToHelp }}
>
	<p class="mt-4 text-base leading-relaxed text-muted">
		{m.help.integrations.summary}
	</p>
	<GuideList {pages} />
	<p class="mt-6 text-base leading-relaxed text-ink">
		{m.help.integrations.unreachable}
	</p>
	<p class="mt-4 text-base leading-relaxed text-ink">
		{m.help.integrations.paused}
	</p>
</HelpPage>
