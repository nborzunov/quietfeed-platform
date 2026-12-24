<script lang="ts">
	import { ArrowLeftIcon } from 'phosphor-svelte'
	import type { Snippet } from 'svelte'
	import AppShell from '#lib/components/app-shell.svelte'
	import { iconButtonClass } from '#lib/reader/styles.ts'

	/** A docs page: inside the app's navigation when signed in, on its own when not. */
	let {
		account,
		title,
		back,
		children,
	}: {
		account: { id: string; email: string; searchEnabled: boolean } | null
		title: string
		back: { href: string; label: string }
		children: Snippet
	} = $props()
</script>

{#snippet content()}
	<main
		id="reader"
		tabindex="-1"
		class="mx-auto max-w-2xl px-4 py-6 outline-none sm:px-6 sm:py-10"
	>
		<header class="flex items-center gap-3">
			<a href={back.href} class={iconButtonClass} aria-label={back.label}>
				<ArrowLeftIcon size={22} aria-hidden="true" />
			</a>
			<h1 class="text-xl font-bold text-ink">{title}</h1>
		</header>
		{@render children()}
	</main>
{/snippet}

{#if account}
	<AppShell {account}>{@render content()}</AppShell>
{:else}
	{@render content()}
{/if}
