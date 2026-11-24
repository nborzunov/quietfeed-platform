<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import ReaderWaiting from '#lib/components/reader-waiting.svelte'
	import SettingsView from './settings-view.svelte'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

<svelte:head><title>{m.settings} {m.pageTitleSuffix}</title></svelte:head>
{#if !data.account && data.connection}
	<!-- The account can't be read yet (the banner says why and retries): wait calmly, never the signed-out tabs. -->
	<ReaderWaiting
		title={m.errors.settingsWaitingTitle}
		description={m.errors.settingsWaitingDescription}
	/>
{:else}
	{#key data.account?.id}
		<SettingsView account={data.account} />
	{/key}
{/if}
