<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import type { FeedChoice } from '#lib/api.ts'
	import { quietButtonClass } from '#lib/reader/styles.ts'
	import { feedAddress } from '#lib/reader/text.ts'

	/** The feeds of a pasted page, for the reader to pick the one to preview. */
	let {
		choices,
		chosen,
		disabled,
		onChoose,
	}: {
		choices: FeedChoice[]
		/** The feed being checked or shown below. */
		chosen: string
		disabled: boolean
		onChoose: (link: string) => void
	} = $props()
	const headingId = $props.id()
</script>

<section class="mt-6" aria-labelledby={headingId} data-feed-choices>
	<h3
		id={headingId}
		tabindex="-1"
		class="text-base font-bold text-ink outline-none"
		{@attach (element) => {
			// Someone still in the field keeps their place there.
			if (document.activeElement?.id !== 'source-link') element.focus()
		}}
	>
		{m.pickAFeed}
	</h3>
	<ul class="mt-3 grid gap-2">
		{#each choices as { title, link } (link)}
			<li>
				<button
					type="button"
					class="{quietButtonClass} w-full justify-start text-left aria-pressed:border-accent/30 aria-pressed:bg-accent-soft"
					aria-pressed={chosen === link}
					{disabled}
					onclick={() => onChoose(link)}
				>
					<span class="grid min-w-0">
						<span class="truncate">{title || feedAddress(link)}</span>
						{#if title}<span class="truncate text-sm font-medium text-muted">
								{feedAddress(link)}
							</span>{/if}
					</span>
				</button>
			</li>
		{/each}
	</ul>
</section>
