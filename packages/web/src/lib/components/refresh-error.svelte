<script lang="ts">
	import type { TimelineFeed } from '#lib/api.ts'
	import { refreshFailureMessage } from '#lib/api-failure.ts'

	/** Why the last refresh failed: stays in view, never only in a tooltip. */
	let { feed }: { feed: TimelineFeed } = $props()
</script>

{#if feed.refresh?.error}<p
		class="mt-3 rounded-lg bg-accent-soft/60 px-3 py-2 text-sm text-accent"
		role="status"
	>
		{refreshFailureMessage(feed.refresh.error)}
	</p>{/if}
