<script lang="ts">
	import type { Snippet } from 'svelte'

	/** One setting: what it is, what it does, and its control or action. */
	let {
		id,
		title,
		description,
		controlId,
		children,
	}: {
		id: string
		title: string
		/** Only where the title alone is not self-explanatory. */
		description?: string
		/** When the control is a field, the title becomes its label. */
		controlId?: string
		children: Snippet
	} = $props()
</script>

<div
	class="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8"
>
	<div class="min-w-0">
		{#if controlId}
			<label for={controlId} id="{id}-title" class="font-semibold text-ink">
				{title}
			</label>
		{:else}
			<h2 id="{id}-title" class="text-base font-semibold text-ink">{title}</h2>
		{/if}
		{#if description}
			<p id="{id}-description" class="mt-1 text-sm leading-relaxed text-muted">
				{description}
			</p>
		{/if}
	</div>
	<div class="shrink-0 sm:max-w-1/2">
		{@render children()}
	</div>
</div>
