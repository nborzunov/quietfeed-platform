<script lang="ts">
	import { CircleNotchIcon } from 'phosphor-svelte'

	/**
	 * The busy indicator inside an action that is waiting (e.g. "Signing in…").
	 * Decorative: the action's label says what is happening. It turns only when
	 * motion is allowed.
	 */
	let { size = 18 }: { size?: number } = $props()
</script>

<CircleNotchIcon
	{size}
	weight="bold"
	class="shrink-0 motion-safe:animate-spin"
	aria-hidden="true"
	data-spinner
/>
