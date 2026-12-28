<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import {
		ArrowCounterClockwiseIcon,
		CheckCircleIcon,
		WarningCircleIcon,
		XIcon,
	} from 'phosphor-svelte'
	import {
		iconButtonClass,
		toastClass,
		undoButtonClass,
	} from '#lib/reader/styles.ts'
	import type { Toast } from '#lib/toasts/toasts.ts'

	/**
	 * The app's toasts (DESIGN.md → Toasts): bottom right on desktop, above the
	 * bottom navigation on mobile. Hover or focus keeps a toast. Two live
	 * regions stay mounted so every message is announced: errors at once,
	 * successes politely.
	 */
	let {
		toasts,
		onDismiss,
		onUndo,
		onHold,
	}: {
		toasts: Toast[]
		onDismiss: (id: number) => void
		onUndo: (id: number) => void
		onHold: (id: number, held: boolean) => void
	} = $props()

	let latest = $derived({
		success: toasts.findLast((toast) => toast.tone === 'success'),
		error: toasts.findLast((toast) => toast.tone === 'error'),
	})
</script>

<section
	class="toast-region pointer-events-none fixed inset-x-3 z-50 mx-auto grid max-w-120 gap-2 md:right-6 md:left-auto md:mx-0 md:w-96"
	aria-label={m.toast.region}
	data-toast-region
>
	{#each toasts as toast (toast.id)}
		<div
			class="{toastClass} motion-rise pointer-events-auto flex min-h-14 items-center gap-3 py-2 pr-2 pl-4"
			role="group"
			aria-label={toast.message}
			data-toast={toast.tone}
			onpointerenter={() => onHold(toast.id, true)}
			onpointerleave={() => onHold(toast.id, false)}
			onfocusin={() => onHold(toast.id, true)}
			onfocusout={(event) => {
				if (event.currentTarget.contains(event.relatedTarget as Node | null))
					return
				onHold(toast.id, false)
			}}
		>
			{#if toast.tone === 'error'}
				<WarningCircleIcon
					size={18}
					weight="fill"
					class="shrink-0 text-accent"
					aria-hidden="true"
				/>
			{:else}
				<CheckCircleIcon
					size={18}
					weight="fill"
					class="shrink-0 text-muted"
					aria-hidden="true"
				/>
			{/if}
			<p class="min-w-0 flex-1 text-sm font-semibold">{toast.message}</p>
			{#if toast.undo}
				<button
					type="button"
					class={undoButtonClass}
					onclick={() => onUndo(toast.id)}
				>
					<ArrowCounterClockwiseIcon
						size={16}
						weight="bold"
						aria-hidden="true"
					/>
					{m.undo}
				</button>
			{/if}
			<button
				type="button"
				class={iconButtonClass}
				aria-label={m.dismiss}
				onclick={() => onDismiss(toast.id)}
			>
				<XIcon size={16} aria-hidden="true" />
			</button>
		</div>
	{/each}
</section>
<p class="sr-only" aria-live="assertive" data-toast-announcement="error">
	{latest.error?.message ?? ''}
</p>
<p class="sr-only" aria-live="polite" data-toast-announcement="success">
	{latest.success?.message ?? ''}
</p>

<style>
	.toast-region {
		bottom: 1.5rem;
	}
	/* Above the mobile bottom navigation (4.5rem plus the safe area). */
	@media (max-width: 767px) {
		.toast-region {
			bottom: calc(4.5rem + env(safe-area-inset-bottom, 0px) + 0.75rem);
		}
	}
</style>
