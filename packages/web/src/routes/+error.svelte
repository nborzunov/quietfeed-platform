<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { page } from '$app/state'
	import { ArrowClockwiseIcon } from 'phosphor-svelte'
	import { primaryButtonClass, quietButtonClass } from '#lib/reader/styles.ts'
	import CenteredPage from '#lib/components/centered-page.svelte'

	/** Never the framework's own error text: a missing page or a calm retry. */
	let missing = $derived(page.status === 404)
	let title = $derived(
		missing ? m.errors.pageNotFoundTitle : m.errors.pageErrorTitle,
	)
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<CenteredPage {title}>
	<p class="mt-3 text-base leading-relaxed text-muted">
		{missing ? m.errors.pageNotFoundDescription : m.errors.pageErrorDescription}
	</p>
	<div class="mt-6 flex flex-wrap gap-3">
		<a href="/" class={primaryButtonClass}>{m.goToSubscriptions}</a>
		{#if !missing}
			<button
				type="button"
				class={quietButtonClass}
				onclick={() => location.reload()}
			>
				<ArrowClockwiseIcon size={18} aria-hidden="true" />
				<span>{m.retry}</span>
			</button>
		{/if}
	</div>
</CenteredPage>
