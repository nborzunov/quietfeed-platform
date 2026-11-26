<script lang="ts">
	import CenteredPage from './centered-page.svelte'

	/**
	 * While the account can't be read yet (the connection banner says why and the
	 * shell retries): a calm wait, never the signed-out view.
	 */
	let { title, description }: { title: string; description: string } = $props()
</script>

<CenteredPage {title}>
	<p class="mt-3 text-base leading-relaxed text-muted">{description}</p>
</CenteredPage>
