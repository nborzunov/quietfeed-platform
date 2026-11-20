<script lang="ts">
	import { Tabs } from 'bits-ui'
	import { messages as m, languages } from '#lib/i18n/en.ts'
	import { theme } from '#lib/reader/theme.svelte.ts'
	import { fieldClass, quietButtonClass } from '#lib/reader/styles.ts'
</script>

<svelte:head><title>{m.settings} {m.pageTitleSuffix}</title></svelte:head>
<main id="reader" class="mx-auto max-w-3xl px-6 py-8 sm:py-12">
	<a href="/" class={quietButtonClass}>{m.backToSubscriptions}</a>
	<h1 class="mt-8 text-2xl font-bold">{m.settings}</h1>
	<p class="mt-2 text-muted">{m.settingsDescription}</p>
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
		<Tabs.Content value="general" class="py-8">
			<label for="language" class="mb-2 block font-semibold">
				{m.language}
			</label>
			<select id="language" class={fieldClass} value="en">
				{#each languages as language (language.code)}<option
						value={language.code}
					>
						{language.label}
					</option>{/each}
			</select>
			<p class="mt-3 text-sm text-muted">{m.languageDescription}</p>
		</Tabs.Content>
		<Tabs.Content value="appearance" class="py-8">
			<label for="theme" class="mb-2 block font-semibold">{m.colorTheme}</label>
			<select
				id="theme"
				class={fieldClass}
				value={theme.dark ? 'dark' : 'light'}
				onchange={(event) => theme.choose(event.currentTarget.value === 'dark')}
			>
				<option value="light">{m.light}</option><option value="dark">
					{m.dark}
				</option>
			</select>
			<p class="mt-3 text-sm text-muted">{m.themeDescription}</p>
		</Tabs.Content>
	</Tabs.Root>
</main>

<style>
	main :global(.settings-tab[data-state='active']) {
		background-color: var(--color-reader);
		color: var(--color-ink);
	}
</style>
