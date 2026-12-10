<script lang="ts">
	import AppShell from '#lib/components/app-shell.svelte'
	import DigestPage from '#lib/components/digests/digest-page.svelte'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

<AppShell account={data.account}>
	{#key data.digestId}
		<DigestPage digestId={data.digestId} userId={data.account.id} />
	{/key}
</AppShell>
