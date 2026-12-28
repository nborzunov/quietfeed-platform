<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'

	/** Placeholder rows while the first search has no answer yet. */
	let { rows }: { rows: number } = $props()
</script>

<p class="sr-only" role="status">{m.search.searching}</p>
<div class="motion-breathe grid gap-1 p-2" aria-hidden="true">
	{#each { length: rows } as _, index (index)}
		<div class="grid gap-2.5 px-4 py-4">
			<div class="h-4 w-3/5 rounded-full bg-hover"></div>
			<div class="h-3 w-11/12 rounded-full bg-sunken"></div>
			<div class="h-3 w-1/3 rounded-full bg-sunken"></div>
		</div>
	{/each}
</div>
