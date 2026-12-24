<script module lang="ts">
	import type { TransitionConfig } from 'svelte/transition'
	import { prefersReducedMotion } from 'svelte/motion'
	import { cubicIn } from 'svelte/easing'

	/**
	 * Hides an empty state in place: the leaving state leaves the layout at once
	 * (so the content replacing it never jumps) and fades over it while its
	 * illustration plays the staged exit (`data-leaving`, see layout.css). Its
	 * parent is the containing block: layout.css positions any element holding an
	 * EmptyState.
	 */
	function leave(node: HTMLElement): TransitionConfig {
		if (prefersReducedMotion.current) return { duration: 0 }
		const before = node.getBoundingClientRect()
		Object.assign(node.style, {
			position: 'absolute',
			width: `${before.width}px`,
			height: `${before.height}px`,
			pointerEvents: 'none',
		})
		const after = node.getBoundingClientRect()
		const dx = before.left - after.left
		const dy = before.top - after.top
		node.dataset.leaving = ''
		return {
			duration: 220,
			easing: cubicIn,
			css: (t) =>
				`opacity: ${t}; transform: translate(${dx}px, ${dy - (1 - t) * 6}px);`,
		}
	}
</script>

<script lang="ts">
	import EmptyIllustration from './empty-illustration.svelte'
	import type { Snippet, ComponentProps } from 'svelte'
	import type { ClassValue } from 'svelte/elements'
	let {
		title,
		description,
		children,
		illustration = 'posts',
		class: frame,
	}: {
		title: string
		/** Text, or text with a link in it. */
		description: string | Snippet
		children?: Snippet
		illustration?: ComponentProps<typeof EmptyIllustration>['variant']
		/** Classes for the frame that places the state (e.g. centring in a pane). */
		class?: ClassValue
	} = $props()
</script>

<!-- Enter: staged illustration then copy (layout.css `.empty-state`); exit: `leave`. -->
<div class={['empty-state', frame]} out:leave>
	<div
		class="empty-state-body mx-auto grid w-full max-w-md justify-items-center gap-3 px-5 py-8 text-center"
	>
		<EmptyIllustration variant={illustration} />
		<h2
			class="empty-state-title text-lg leading-tight font-bold text-balance text-ink"
		>
			{title}
		</h2>
		<p
			class="empty-state-description max-w-sm text-base leading-relaxed text-pretty text-muted"
		>
			{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
		</p>
		{#if children}{@render children()}{/if}
	</div>
</div>
