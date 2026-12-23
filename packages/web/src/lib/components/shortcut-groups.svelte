<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import KeyHint from '#lib/components/key-hint.svelte'
	import type { ShortcutListGroup } from '#lib/shortcuts/list.ts'

	/** Every shortcut with its current key, by area: the shortcut list dialog and its Help guide. */
	let { groups }: { groups: ShortcutListGroup[] } = $props()
	const id = $props.id()
</script>

<div class="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2">
	{#each groups as group (group.group)}
		<section aria-labelledby="{id}-{group.group}">
			<h3
				id="{id}-{group.group}"
				class="text-xs font-semibold tracking-widest text-muted uppercase"
			>
				{group.label}
			</h3>
			<ul class="mt-2">
				{#each group.rows as row (row.id)}
					<li
						class="flex min-h-10 items-center justify-between gap-4 border-b border-line/50 py-1.5 text-sm text-ink"
						data-shortcut-row={row.id}
					>
						<span>{row.label}</span>
						{#if 'range' in row.keys}
							<KeyHint range={row.keys.range} variant="surface" announce />
						{:else if row.keys.binding}
							<KeyHint binding={row.keys.binding} variant="surface" announce />
						{:else}
							<span class="text-muted">{m.shortcuts.noKey}</span>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>
