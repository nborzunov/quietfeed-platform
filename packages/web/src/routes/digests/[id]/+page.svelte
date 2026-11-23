<script lang="ts">
	import DigestPage from '#lib/components/digests/digest-page.svelte'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
</script>

{#key data.digestId}
	<DigestPage digestId={data.digestId} userId={data.account.id} />
{/key}
