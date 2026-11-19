<script lang="ts">
	import type { Snippet } from 'svelte'
	/** Decorative icon well shared by primary action buttons; the parent owns its action and name. */
	let { children, animate = true }: { children: Snippet; animate?: boolean } =
		$props()
</script>

<span
	class={[
		'grid size-7 place-items-center rounded-full bg-canvas/10',
		animate &&
			'transition-transform duration-(--duration-control) ease-control group-hover:translate-x-0.5',
	]}
	aria-hidden="true"
>
	{@render children()}
</span>
