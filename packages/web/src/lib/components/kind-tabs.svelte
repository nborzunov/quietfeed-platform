<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { Tabs } from 'bits-ui'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import type { KindFilter } from '#lib/reader/href.ts'
	import { segmentTabClass } from '#lib/reader/styles.ts'

	/** The Kind tabs (All, Posts, Video, Podcast), inside a `Tabs.Root` that holds the value. */
	let {
		label,
		describe,
	}: {
		label: string
		/** A fuller accessible name for a tab, such as one with its count. */
		describe?: (kind: KindFilter, label: string) => string
	} = $props()

	const tabs: [KindFilter, string][] = [
		['all', m.all],
		['posts', m.posts],
		['video', m.video],
		['podcast', m.podcast],
	]
</script>

<Tabs.List
	class="mt-4 grid grid-cols-4 gap-0.5 rounded-xl bg-sunken/60 p-1"
	aria-label={label}
>
	{#each tabs as [kind, name] (kind)}
		<Tabs.Trigger
			value={kind}
			aria-label={describe?.(kind, name)}
			class="flex min-h-10 items-center justify-center gap-1 rounded-lg px-1 py-2 text-xs font-semibold {segmentTabClass}"
		>
			<KindIcon {kind} size={15} />
			<span>{name}</span>
		</Tabs.Trigger>
	{/each}
</Tabs.List>
