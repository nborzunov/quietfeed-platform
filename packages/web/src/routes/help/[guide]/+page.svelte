<script lang="ts">
	import { onMount } from 'svelte'
	import { afterNavigate, beforeNavigate } from '$app/navigation'
	import GuideArticle from '#lib/components/help/guide-article.svelte'
	import HelpPage from '#lib/components/help/help-page.svelte'
	import ShortcutGroups from '#lib/components/shortcut-groups.svelte'
	import { HELP_HREF } from '#lib/help/href.ts'
	import { messages as m } from '#lib/i18n/en.ts'
	import { scrollMemory } from '#lib/navigation/scroll-memory.ts'
	import { shortcutListGroups } from '#lib/shortcuts/list.ts'
	import { finePointer } from '#lib/shortcuts/pointer.ts'
	import { shortcuts } from '#lib/shortcuts/state.ts'
	import type { PageProps } from './$types'

	/** Signed in, the app shell scrolls rather than the window. */
	const scroll = scrollMemory({ guide: '[data-shell-viewport]' })
	export const snapshot = { capture: scroll.capture, restore: scroll.restore }
	onMount(() => scroll.track())
	beforeNavigate(() => scroll.freeze())
	afterNavigate(() => scroll.resume())

	let { data }: PageProps = $props()
	/** Settings has a Shortcuts tab only for devices that can use them. */
	let actionAvailable = $derived(
		!!data.account && (data.guide.slug !== 'shortcuts' || $finePointer),
	)
</script>

<svelte:head>
	<title>{data.guide.title} {m.pageTitleSuffix}</title>
</svelte:head>

<HelpPage
	account={data.account}
	title={data.guide.title}
	back={{ href: HELP_HREF, label: m.help.backToHelp }}
>
	<GuideArticle guide={data.guide} {actionAvailable}>
		{#if data.guide.slug === 'shortcuts'}
			<h2 class="mt-8 text-lg font-bold text-ink">{m.help.yourShortcuts}</h2>
			{#if $finePointer}
				<ShortcutGroups groups={shortcutListGroups($shortcuts.bindings)} />
			{:else}
				<p class="mt-2 text-base leading-relaxed text-ink">
					{m.help.shortcutsNeedKeyboard}
				</p>
			{/if}
		{/if}
	</GuideArticle>
</HelpPage>
