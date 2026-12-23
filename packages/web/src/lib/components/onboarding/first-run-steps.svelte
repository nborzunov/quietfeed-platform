<script lang="ts">
	import { ArrowRightIcon } from 'phosphor-svelte'
	import { messages as m } from '#lib/i18n/en.ts'
	import { GETTING_STARTED_HREF } from '#lib/help/href.ts'
	import { textButtonClass } from '#lib/reader/styles.ts'

	/** The way from an empty library to a first Post, inside its EmptyState. */
</script>

<div class="grid justify-items-center gap-2">
	<ol class="grid gap-3 text-left" aria-label={m.onboarding.stepsLabel}>
		{#each m.onboarding.steps as step, index (step)}
			<li class="flex items-center gap-3 text-base text-ink">
				<span
					class="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-sm font-bold text-accent"
					aria-hidden="true"
				>
					{index + 1}
				</span>
				{step}
			</li>
		{/each}
	</ol>
	<a href={GETTING_STARTED_HREF} class="{textButtonClass} gap-2">
		{m.onboarding.gettingStarted}
		<ArrowRightIcon size={16} aria-hidden="true" />
	</a>
</div>
