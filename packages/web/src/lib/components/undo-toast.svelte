<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { ArrowCounterClockwiseIcon, ChecksIcon, XIcon } from 'phosphor-svelte'
	import { iconButtonClass, toastClass } from '#lib/reader/styles.ts'
	import KeyHint from '#lib/components/key-hint.svelte'
	import { shortcutBindings } from '#lib/shortcuts/bindings.ts'
	import { ariaKeyShortcuts } from '#lib/shortcuts/keys.ts'

	/**
	 * Transient feedback with Undo (Mark all as read). The owner decides how
	 * long it stays; hover and focus ask it to wait (`onHold`). The owner also
	 * announces the message in a live region that stays mounted.
	 */
	let {
		message,
		durationMs,
		paused,
		onUndo,
		onDismiss,
		onHold,
	}: {
		message: string
		/** How long the time-left line runs. */
		durationMs: number
		paused: boolean
		onUndo: () => void
		onDismiss: () => void
		/** True while the toast has hover or focus. */
		onHold: (held: boolean) => void
	} = $props()

	let hovered = false
	let focused = false
	function hold() {
		onHold(hovered || focused)
	}
</script>

<div
	class="{toastClass} pointer-events-auto relative flex min-h-14 w-full items-center gap-3 overflow-hidden py-2 pr-2 pl-4"
	role="group"
	aria-label={message}
	onpointerenter={() => {
		hovered = true
		hold()
	}}
	onpointerleave={() => {
		hovered = false
		hold()
	}}
	onfocusin={() => {
		focused = true
		hold()
	}}
	onfocusout={(event) => {
		if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
		focused = false
		hold()
	}}
	data-undo-toast
>
	<ChecksIcon size={18} class="shrink-0 text-muted" aria-hidden="true" />
	<p class="min-w-0 flex-1 text-sm font-semibold">{message}</p>
	<button
		type="button"
		class="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-accent transition-colors duration-(--duration-control) ease-control hover:bg-hover"
		aria-keyshortcuts={ariaKeyShortcuts($shortcutBindings['list.undo'])}
		onclick={onUndo}
	>
		<ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden="true" />
		{m.undo}<KeyHint action="list.undo" variant="surface" class="ml-1" />
	</button>
	<button
		type="button"
		class={iconButtonClass}
		aria-label={m.dismiss}
		onclick={onDismiss}
	>
		<XIcon size={16} aria-hidden="true" />
	</button>
	<span
		class={[
			'time-left absolute inset-x-0 bottom-0 h-0.5 origin-left bg-accent/55 motion-reduce:hidden',
			paused && 'paused',
		]}
		style:--undo-ms={durationMs}
		aria-hidden="true"
	></span>
</div>

<style>
	.time-left {
		/* --undo-ms is a number of milliseconds. */
		animation: time-left calc(var(--undo-ms) * 1ms) linear forwards;
	}
	.time-left.paused {
		animation-play-state: paused;
	}
	@keyframes time-left {
		from {
			transform: scaleX(1);
		}
		to {
			transform: scaleX(0);
		}
	}
</style>
