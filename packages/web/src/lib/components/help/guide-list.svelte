<script lang="ts">
	import { CaretRightIcon } from 'phosphor-svelte'
	import { settingsListClass } from '#lib/reader/styles.ts'

	let {
		pages,
	}: {
		pages: readonly { href: string; title: string; summary: string }[]
	} = $props()
</script>

<ul class="mt-6 overflow-hidden {settingsListClass}">
	{#each pages as page (page.href)}
		<li>
			<a
				href={page.href}
				class="flex min-h-18 items-center gap-3 px-5 py-3 transition-colors duration-(--duration-control) ease-control hover:bg-hover"
			>
				<span class="min-w-0 flex-1">
					<span class="block text-base font-bold text-ink">{page.title}</span>
					<span class="mt-0.5 block text-sm text-muted">{page.summary}</span>
				</span>
				<CaretRightIcon
					size={18}
					class="shrink-0 text-muted"
					aria-hidden="true"
				/>
			</a>
		</li>
	{/each}
</ul>
