<script lang="ts">
	import { ArrowRightIcon, PlusIcon } from 'phosphor-svelte'
	import ButtonIcon from '#lib/components/button-icon.svelte'
	import EmptyState from '#lib/components/empty-state.svelte'
	import KindIcon from '#lib/components/kind-icon.svelte'
	import { GETTING_STARTED_HREF } from '#lib/help/href.ts'
	import { messages as m } from '#lib/i18n/en.ts'
	import { suggestedSources } from '#lib/onboarding/suggested.ts'
	import {
		primaryButtonClass,
		quietButtonClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'
	import { kindLabel } from '#lib/reader/text.ts'

	/** The whole reader while a new reader follows nothing. */
	let {
		onAdd,
		onPick,
	}: {
		onAdd: () => void
		/** A suggested Source's link. */
		onPick: (link: string) => void
	} = $props()
</script>

<EmptyState
	class="grid h-full place-items-center overflow-y-auto"
	illustration="subscriptions"
	title={m.onboarding.title}
	description={m.onboarding.description}
>
	<button
		type="button"
		class="{primaryButtonClass} mt-2 w-full sm:w-auto"
		onclick={onAdd}
	>
		{m.addASubscription}<ButtonIcon>
			<PlusIcon size={17} aria-hidden="true" />
		</ButtonIcon>
	</button>
	<p id="suggested-sources" class="mt-5 text-sm text-muted">
		{m.onboarding.suggestedLabel}
	</p>
	<ul
		class="flex flex-wrap justify-center gap-2"
		aria-labelledby="suggested-sources"
	>
		{#each suggestedSources as suggested (suggested.link)}
			<li>
				<button
					type="button"
					class={quietButtonClass}
					onclick={() => onPick(suggested.link)}
				>
					<span class="text-muted"><KindIcon kind={suggested.kind} /></span>
					<span class="sr-only">{kindLabel(suggested.kind)}</span>
					{suggested.name}
				</button>
			</li>
		{/each}
	</ul>
	<a href={GETTING_STARTED_HREF} class="{textButtonClass} mt-3 gap-2">
		{m.onboarding.gettingStarted}
		<ArrowRightIcon size={16} aria-hidden="true" />
	</a>
</EmptyState>
