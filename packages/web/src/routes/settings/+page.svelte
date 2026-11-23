<script lang="ts">
	import { ArrowLeftIcon } from 'phosphor-svelte'
	import { Tabs } from 'bits-ui'
	import { messages as m, languages } from '#lib/i18n/en.ts'
	import { theme } from '#lib/reader/theme.svelte.ts'
	import { fieldClass, iconButtonClass } from '#lib/reader/styles.ts'
</script>

<svelte:head><title>{m.settings} {m.pageTitleSuffix}</title></svelte:head>
<main id="reader" class="mx-auto max-w-2xl px-6 py-6 sm:py-10">
	<header class="flex items-center gap-3">
		<a href="/" class={iconButtonClass} aria-label={m.backToSubscriptions}>
			<ArrowLeftIcon size={22} aria-hidden="true" />
		</a>
		<h1 class="text-xl font-bold">{m.settings}</h1>
	</header>
	<Tabs.Root value="general" class="mt-8">
		<Tabs.List
			aria-label={m.settings}
			class="flex gap-2 border-b border-line pb-3"
		>
			<Tabs.Trigger
				value="general"
				class="settings-tab rounded-xl px-4 py-3 font-semibold text-muted"
			>
				{m.general}
			</Tabs.Trigger>
			<Tabs.Trigger
				value="appearance"
				class="settings-tab rounded-xl px-4 py-3 font-semibold text-muted"
			>
				{m.appearance}
			</Tabs.Trigger>
		</Tabs.List>
		<Tabs.Content
			value="general"
			class="grid gap-3 py-6 sm:grid-cols-2 sm:items-center sm:gap-6"
		>
			<label for="language" class="font-semibold">
				{m.language}
			</label>
			<select id="language" class={fieldClass} value="en">
				{#each languages as language (language.code)}<option
						value={language.code}
					>
						{language.label}
					</option>{/each}
			</select>
		</Tabs.Content>
		<Tabs.Content
			value="appearance"
			class="grid gap-3 py-6 sm:grid-cols-2 sm:items-center sm:gap-6"
		>
			<label for="theme" class="font-semibold">{m.colorTheme}</label>
			<select
				id="theme"
				class={fieldClass}
				value={theme.preference}
				onchange={(event) => theme.choose(event.currentTarget.value)}
			>
				<option value="system">{m.system}</option><option value="light">
					{m.light}
				</option><option value="dark">
					{m.dark}
				</option>
			</select>
		</Tabs.Content>
	</Tabs.Root>
</main>

<style>
	main :global(.settings-tab[data-state='active']) {
		background-color: var(--color-reader);
		color: var(--color-ink);
	}
</style>
